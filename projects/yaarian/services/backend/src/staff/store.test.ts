// T-053 K1: results of reports and the staff log, against the database.
import { inspect } from "node:util";

import { AccountStatusReason } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { transact } from "../db.js";
import { deleteExpiredReports, preserveReport } from "../safety/routes.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeReport, openReport, REPORT_OUTCOMES, reopenReport, STAFF_ACTIONS, writeStaffLog, type StaffLogEntry } from "./store.js";

describe.skipIf(skipDbTests)("report results and the staff log", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let made = 0;
  beforeAll(async () => {
    db = await isolatedDatabase();
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ('acct_a', 'k1_a', '2026-12-16', true), ('acct_b', 'k1_b', '2026-12-16', true)`);
  }, 40_000);
  afterAll(async () => { await db?.close(); });

  const sql = async (text: string, args: unknown[] = []) => (await db.pool.query(text, args)).rows;
  // Stored with the columns an older server knows, and no other.
  async function report(retainDays = 30): Promise<string> {
    const id = `rpt_${String(++made).padStart(24, "0")}`;
    await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, 'acct_a', 'acct_b', 'profile', 'other', now(), now() + make_interval(days => $2))`, [id, retainDays]);
    return id;
  }
  const row = async (id: string) => (await sql("SELECT * FROM reports WHERE id = $1", [id]))[0];
  const lines = (id: string) => sql("SELECT staff, action, account_id FROM staff_log WHERE report_id = $1 ORDER BY n", [id]);
  const line = (action: string, staff = "s1") => ({ staff, action, account_id: null });
  const run = <T>(operation: (client: PoolClient) => Promise<T>) => transact(db.pool, operation);
  const open = (id: string, staff = "s1") => run((c) => openReport(c, staff, id));
  const close = (id: string, staff = "s1", note?: string) => run((c) => closeReport(c, staff, id, "no_breach", note));
  const reopen = (id: string, staff = "s1") => run((c) => reopenReport(c, staff, id));

  it("opens, closes and reopens, says what it found, and writes a line only for what happened", async () => {
    const id = await report();
    const kept = (await row(id)).retain_until;
    expect([await open("rpt_none"), await close("rpt_none"), await reopen("rpt_none")]).toEqual(Array(3).fill("not_found"));
    expect([await close(id), await reopen(id)]).toEqual(["not_opened", "not_closed"]);
    expect(await lines(id)).toEqual([]);

    expect(await open(id)).toBe("opened");
    const first = (await row(id)).opened_at;
    expect([await open(id, "s2"), await close(id, "s2", "n".repeat(500)), await close(id)]).toEqual(["already_opened", "closed", "already_closed"]);
    expect(await row(id)).toMatchObject({ opened_at: first, closed_by: "s2", outcome: "no_breach", note: "n".repeat(500), retain_until: kept });
    expect(await reopen(id)).toBe("reopened");
    expect(await row(id)).toMatchObject({ opened_at: first, closed_at: null, closed_by: null, outcome: null, note: null, retain_until: kept });
    // No line of a report shows the reported account.
    expect(await lines(id)).toEqual([line("open_report"), line("open_report", "s2"), line("close_report", "s2"), line("reopen_report")]);
  });

  // The first holds its transaction until the second is seen to wait for the row.
  async function inTurn<A, B>(first: (c: PoolClient) => Promise<A>, second: (c: PoolClient) => Promise<B>): Promise<[A, B]> {
    let later!: Promise<B>;
    const early = await run(async (client) => {
      const result = await first(client);
      later = run(second);
      await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE application_name = current_setting('application_name') AND wait_event_type = 'Lock'`))[0].n).toBe(1);
      return result;
    });
    return [early, await later];
  }

  it("lets one of two at the same moment win, and tells the other", async () => {
    const id = await report();
    expect(await inTurn((c) => openReport(c, "s1", id), (c) => openReport(c, "s2", id))).toEqual(["opened", "already_opened"]);
    expect(await inTurn((c) => closeReport(c, "s1", id, "breach_action"), (c) => closeReport(c, "s2", id, "false_report")))
      .toEqual(["closed", "already_closed"]);
    expect(await row(id)).toMatchObject({ closed_by: "s1", outcome: "breach_action" });
    expect(await inTurn((c) => reopenReport(c, "s1", id), (c) => reopenReport(c, "s2", id))).toEqual(["reopened", "not_closed"]);
    expect(await lines(id)).toEqual([line("open_report"), line("open_report", "s2"), line("close_report"), line("reopen_report")]);
  });

  it("does nothing when the log line cannot be written", async () => {
    const [fresh, opened, closed] = [await report(), await report(), await report()];
    await open(opened);
    await open(closed);
    await close(closed);
    const before = [await row(fresh), await row(opened), await row(closed)];
    await sql("ALTER TABLE staff_log ADD CONSTRAINT k1_no_line CHECK (false) NOT VALID");
    try {
      for (const attempt of [() => open(fresh), () => close(opened), () => reopen(closed)]) {
        await expect(attempt()).rejects.toThrow("staff_store_failed");
      }
    } finally {
      await sql("ALTER TABLE staff_log DROP CONSTRAINT k1_no_line");
    }
    expect([await row(fresh), await row(opened), await row(closed)]).toEqual(before);
    // With the line allowed again, the same call goes through: it was the line that stopped it.
    expect(await open(fresh)).toBe("opened");
  });

  it("leaves retention as it was for opened, closed and preserved reports", async () => {
    const [due, dueClosed, kept] = [await report(-1), await report(-1), await report()];
    await preserveReport(db.pool, kept);
    const until = (await row(kept)).retain_until;
    for (const id of [due, dueClosed, kept]) await open(id);
    await close(dueClosed, "s1", "gone with its report");
    expect(await close(kept)).toBe("closed");
    // Preserved, closed and past its time: the job passes it by, and does not stop on it (F-T-053-213).
    const old = await report();
    await open(old);
    await close(old);
    await sql("UPDATE reports SET preserved = true, preserved_at = '2025-01-02Z', retain_until = '2026-01-02Z' WHERE id = $1", [old]);
    await deleteExpiredReports(db.pool);
    expect(await row(old)).toBeDefined();
    expect([await row(due), await row(dueClosed)]).toEqual([undefined, undefined]);
    expect(await lines(dueClosed)).toHaveLength(2);
    expect((await row(kept)).retain_until).toEqual(until);
    await expect(sql("DELETE FROM reports WHERE id = $1", [kept])).rejects.toThrow("cannot be deleted");
    await expect(sql("UPDATE reports SET retain_until = now() WHERE id = $1", [kept])).rejects.toThrow("cannot be reduced");
  });

  const CLOSED = { opened_at: "now()", closed_at: "now()", closed_by: "'s1'", outcome: "'no_breach'" };
  it.each<Record<string, string>>([
    { closed_at: "now()" }, { closed_by: "'s1'" }, { outcome: "'no_breach'" }, { ...CLOSED, closed_at: "NULL" },
    { ...CLOSED, closed_by: "NULL" }, { ...CLOSED, outcome: "NULL" }, { ...CLOSED, outcome: "'fine'" }, { ...CLOSED, closed_by: "'Sam'" },
    { opened_at: "now()", note: "'open'" }, { ...CLOSED, note: "''" }, { ...CLOSED, note: "repeat('n', 501)" },
    { ...CLOSED, opened_at: "NULL" }, { ...CLOSED, opened_at: "now() + interval '1 second'" },
  ])("refuses a report with %o", async (columns) => {
    const change = Object.entries(columns).map(([column, value]) => `${column} = ${value}`).join(", ");
    await expect(sql(`UPDATE reports SET ${change} WHERE id = $1`, [await report()]))
      .rejects.toMatchObject({ constraint: "reports_result_check" });
  });

  const ACCOUNT = { accountId: `acct_${"b".repeat(24)}` };
  const REPORT = { reportId: `rpt_${"b".repeat(24)}` };
  const BOTH = { ...ACCOUNT, ...REPORT };
  const entry = (action: string, more: object = {}) =>
    run((c) => writeStaffLog(c, { staff: "s1", action, ...more } as StaffLogEntry));
  // Past the store, so that the database's own answer is seen.
  const insert = (action: string, more: Record<string, unknown>) => sql(`INSERT INTO staff_log
    (staff, action, account_id, report_id, reason, suspended_until) VALUES ($1,$2,$3,$4,$5,$6)`,
  [more.staff ?? "s1", action, more.accountId, more.reportId, more.reason, more.suspendedUntil]);

  it("takes the ids that belong to each action", async () => {
    const count = async () => (await sql("SELECT count(*)::int AS n FROM staff_log WHERE at > now() - interval '1 minute'"))[0].n;
    const before = await count();
    // Every word of the code's lists, against the database (F-T-053-213).
    const ids = (action: string) => ["suspend", "ban", "lift", "close_account", "empty_bio"].includes(action) ? ACCOUNT
      : ["list", "invite", "refused"].includes(action) ? {} : REPORT;
    for (const action of STAFF_ACTIONS) await entry(action, ids(action));
    for (const reason of AccountStatusReason.options) {
      for (const action of ["suspend", "ban"]) await entry(action, { ...ACCOUNT, reason });
    }
    await entry("suspend", { ...ACCOUNT, suspendedUntil: new Date("2027-01-01T00:00:00Z") });
    for (const more of [ACCOUNT, REPORT]) await entry("refused", more);
    expect(await count() - before).toBe(STAFF_ACTIONS.length + 2 * AccountStatusReason.options.length + 3);
  });

  it("stores every outcome, and leaves the report check unvalidated (F-T-053-213)", async () => {
    for (const outcome of REPORT_OUTCOMES) {
      const id = await report();
      await open(id);
      expect(await run((c) => closeReport(c, "s1", id, outcome))).toBe("closed");
    }
    expect(await sql(`SELECT convalidated FROM pg_constraint WHERE conname = 'reports_result_check'
      AND connamespace = current_schema()::regnamespace`)).toEqual([{ convalidated: false }]);
  });

  it("has a type that cannot name an account and a report on one line", () => {
    // @ts-expect-error F-T-053-206: a ban takes no report id.
    const ban: StaffLogEntry = { staff: "s1", action: "ban", ...BOTH };
    // @ts-expect-error A line about a report takes no account id.
    const open: StaffLogEntry = { staff: "s1", action: "open_report", ...BOTH };
    // @ts-expect-error One of the two, also for a refusal.
    const refused: StaffLogEntry = { staff: "s1", action: "refused", ...BOTH };
    // @ts-expect-error F-T-053-211: a reason stands on suspend and ban only.
    const lift: StaffLogEntry = { staff: "s1", action: "lift", ...ACCOUNT, reason: "spam" };
    expect([ban, open, refused, lift]).toHaveLength(4);
  });

  it.each<[string, object]>([
    ["suspend", {}], ["ban", REPORT], ["lift", {}], ["close_account", {}], ["open_report", {}], ["close_report", { ...ACCOUNT, ...REPORT }],
    ["reopen_report", ACCOUNT], ["preserve", { ...ACCOUNT, ...REPORT }], ["refused", { ...ACCOUNT, ...REPORT }], ["list", ACCOUNT],
    ["invite", REPORT], ["shout", {}], ["list", { staff: "Sam" }], ["ban", { accountId: "a handle" }],
    ["preserve", { reportId: "free text" }], ["ban", { ...ACCOUNT, reason: "rude" }],
    ["ban", { ...ACCOUNT, suspendedUntil: new Date("2027-01-01T00:00:00Z") }],
    ["suspend", { ...ACCOUNT, suspendedUntil: new Date("1999-01-01T00:00:00Z") }],
    // F-T-053-206: an account and a report on one line would say for good who was reported (D-498).
    ["suspend", BOTH], ["ban", BOTH], ["lift", BOTH], ["close_account", BOTH],
    // F-T-053-211 and 213.
    ["ban", { accountId: "acct_15551234567" }], ["refused", { reportId: "rpt_Sam_Smith_lives_at_Elm_Street_5" }],
    ["ban", { accountId: `acct_${"b".repeat(25)}` }], ["open_report", { ...REPORT, reason: "spam" }],
    ["lift", { ...ACCOUNT, reason: "spam" }], ["list", { reason: "spam" }], ["list", { staff: "s1000" }],
    ["suspend", { ...ACCOUNT, suspendedUntil: new Date("+010000-01-01T00:00:00Z") }],
    ["refused", { ...ACCOUNT, reason: "spam" }], // F-T-053-229
  ])("refuses a line %s with %o", async (action, more) => {
    await expect(insert(action, more as Record<string, unknown>)).rejects.toMatchObject({ code: "23514" });
  });

  it("numbers and times every line itself (F-T-053-207)", async () => {
    const forced = `INSERT INTO staff_log (n, at, staff, action) OVERRIDING SYSTEM VALUE VALUES (-5, '2020-02-02Z', 's1', 'list')
      RETURNING n > 0 AS numbered, at > now() - interval '1 minute' AS timed, at`;
    const [first, second] = await run(async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      return [(await c.query(forced)).rows[0], (await c.query("SELECT pg_sleep(0.01)"), await c.query(forced)).rows[0]];
    });
    expect([first, second]).toMatchObject([{ numbered: true, timed: true }, { numbered: true, timed: true }]);
    expect(second.at).not.toEqual(first.at);
    // A number taken in advance (F-T-053-229).
    const ahead = await sql(forced.replace("(-5,", "(1000000,").replace("n > 0 AS numbered", "n < 1000000 AS numbered"));
    expect(ahead).toMatchObject([{ numbered: true }]);
  });

  it("closes a report also when the clock stands before its opening (F-T-053-209)", async () => {
    const id = await report();
    await sql("UPDATE reports SET opened_at = clock_timestamp() + interval '1 minute' WHERE id = $1", [id]);
    expect(await close(id)).toBe("closed");
    expect((await row(id)).closed_at).toEqual((await row(id)).opened_at);
  });

  it("never lets out the text of a database error (F-T-053-210)", async () => {
    const id = await report();
    await sql("UPDATE reports SET text = 'SECRET words' WHERE id = $1", [id]);
    await open(id);
    for (const attempt of [() => close(id, "s1", "SECRET\0"), () => close(id, "SECRET"),
      () => run((c) => writeStaffLog(c, { staff: "s1", action: "preserve", reportId: "rpt_SECRET" }))]) {
      const seen = inspect(await attempt().catch((error: unknown) => error), { showHidden: true, depth: 9 });
      expect(seen).toContain("staff_store_failed");
      expect(seen).not.toMatch(/SECRET|rpt_|acct_|Failing row/);
    }
  });

  it("has a word of its own for a note or an outcome that the database would refuse (F-T-053-228)", async () => {
    const id = await report();
    await open(id);
    expect([await close(id, "s1", "n".repeat(501)), await close(id, "s1", ""),
      await run((c) => closeReport(c, "s1", id, "fine" as "no_breach")), await close(id, "s1", "😀".repeat(500))])
      .toEqual(["bad_note", "bad_note", "bad_outcome", "closed"]);
  });

  it("works only inside the caller's transaction (F-T-053-212)", async () => {
    const [fresh, opened, closed] = [await report(), await report(), await report()];
    await open(opened);
    await open(closed);
    await close(closed);
    const before = [await row(fresh), await row(opened), await row(closed), await sql("SELECT count(*) FROM staff_log")];
    const client = await db.pool.connect();
    try {
      for (const attempt of [() => openReport(client, "s1", fresh), () => closeReport(client, "s1", opened, "no_breach"),
        () => reopenReport(client, "s1", closed), () => writeStaffLog(client, { staff: "s1", action: "list" })]) {
        await expect(attempt()).rejects.toThrow("staff_store_needs_transaction");
      }
    } finally {
      client.release();
    }
    expect([await row(fresh), await row(opened), await row(closed), await sql("SELECT count(*) FROM staff_log")]).toEqual(before);
  });

  it("has no column for free text", async () => {
    expect((await sql(`SELECT column_name || ' ' || data_type AS c FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'staff_log' ORDER BY ordinal_position`)).map((r) => r.c)).toEqual([
      "n bigint", "at timestamp with time zone", "staff text", "action text", "account_id text", "report_id text", "reason text",
      "suspended_until timestamp with time zone"]);
  });

  it.each(["UPDATE staff_log SET staff = 's2'", "DELETE FROM staff_log", "TRUNCATE staff_log"])("refuses %s", async (change) => {
    await entry("list");
    const before = await sql("SELECT * FROM staff_log ORDER BY n");
    await expect(sql(change)).rejects.toThrow("the staff log cannot be changed");
    // Also for a session that skips ordinary triggers.
    await expect(run(async (c) => {
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query(change);
    })).rejects.toThrow("the staff log cannot be changed");
    expect(await sql("SELECT * FROM staff_log ORDER BY n")).toEqual(before);
  });
});
