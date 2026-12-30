// T-051 H9a: the command the alarm job asks whether an urgent report waits unopened.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { ago, readFixtures } from "./test-read-fixtures.js";
import { urgentWaiting } from "./urgent.js";

const BACKEND = fileURLToPath(new URL("../..", import.meta.url));
const PHONE = "33333333-3333-4333-8333-333333333333";
const line = (waiting: number, oldest: number | "none", mine = 0) =>
  `urgent_unopened=${waiting} oldest_hours=${oldest} about_reader=${mine} result=${waiting ? "waiting" : "ok"}`;

type Ran = { code: number; out: string; err: string };
function command(env: Record<string, string>, args: string[] = []): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--import", "tsx", "src/staff/waiting.ts", ...args],
      { cwd: BACKEND, timeout: 20_000, env: { PATH: process.env.PATH!, ...env } },
      (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err }));
  });
}

describe.skipIf(skipDbTests)("T-051 H9a: an urgent report waits unopened", () => {
  const t = readFixtures();
  const pair = async () => [await t.account(), await t.account()] as const;
  const env = (more: Record<string, string> = {}) => ({ DEPLOY_ENV: "test", DATABASE_URL: t.url, ...more });
  const none = { line: line(0, "none"), code: 0 };

  it("says ok when there is no report", async () => {
    expect(await urgentWaiting(t.pool)).toEqual(none);
  });

  it.each(["minor_safety", "threats_or_violence", "self_harm"])("counts an unopened %s report", async (category) => {
    const [a, b] = await pair();
    await t.report(a, b, { category, created_at: ago(3.5) });
    expect(await urgentWaiting(t.pool)).toEqual({ line: line(1, 3), code: 1 });
  });

  it("does not count an ordinary, an opened or a closed report", async () => {
    const [a, b] = await pair();
    await t.report(a, b, { category: "other" });
    await t.report(a, b, { category: "self_harm", opened_at: ago(1) });
    await t.report(a, b, { category: "self_harm", opened_at: ago(2), closed_at: ago(1), closed_by: "s1",
      outcome: "no_breach" });
    expect(await urgentWaiting(t.pool)).toEqual(none);
  });

  it("names the oldest of those that wait, in whole hours", async () => {
    const [a, b] = await pair();
    await t.report(a, b, { category: "self_harm", created_at: ago(2.5) });
    await t.report(a, b, { category: "minor_safety", created_at: ago(30.9) });
    await t.report(a, b, { category: "self_harm", created_at: ago(90), opened_at: ago(1) });
    expect(await urgentWaiting(t.pool)).toEqual({ line: line(2, 30), code: 1 });
  });

  it("never names a negative age", async () => {
    const [a, b] = await pair();
    await t.report(a, b, { category: "self_harm", created_at: ago(-5) });
    expect(await urgentWaiting(t.pool)).toEqual({ line: line(1, 0), code: 1 });
  });

  it("leaves out reports about the reader, on every account of the phone, and names their number", async () => {
    const before = await t.account(PHONE, "closed");
    const me = await t.account(PHONE);
    const [a, b] = await pair();
    await t.report(a, me, { category: "self_harm", created_at: ago(50) });
    await t.report(a, before, { category: "minor_safety", created_at: ago(60) });
    await t.report(b, me, { category: "other" });
    await t.report(b, me, { category: "self_harm", opened_at: ago(1) });
    expect(await urgentWaiting(t.pool, me.id)).toEqual({ line: line(0, "none", 2), code: 0 });
    // Without STAFF_ACCOUNT nothing is left out.
    expect(await urgentWaiting(t.pool)).toEqual({ line: line(2, 60), code: 1 });
    await t.report(a, b, { category: "self_harm", created_at: ago(4.5) });
    expect(await urgentWaiting(t.pool, me.id)).toEqual({ line: line(1, 4, 2), code: 1 });
  });

  it("writes no staff log line and reads in a read-only transaction", async () => {
    const [a, b] = await pair();
    await t.report(a, b, { category: "self_harm" });
    // A view in the place of the table, which fails in a transaction that could write.
    await t.sql(`ALTER TABLE reports RENAME TO reports_real;
      CREATE FUNCTION read_only_only() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
        IF current_setting('transaction_read_only') <> 'on' THEN RAISE EXCEPTION 'writable'; END IF; RETURN true; END $$;
      CREATE VIEW reports AS SELECT * FROM reports_real WHERE read_only_only()`);
    try {
      expect(await urgentWaiting(t.pool)).toEqual({ line: line(1, 1), code: 1 });
    } finally {
      await t.sql("DROP VIEW reports; DROP FUNCTION read_only_only(); ALTER TABLE reports_real RENAME TO reports");
    }
    expect(await t.lines()).toEqual([]);
  });

  it("gives up after the limit of 2 s when the table is held (F-T-051-881)", async () => {
    // Two connections open before the clock starts: one holds the lock, one looks.
    const [holder, spare] = [await t.pool.connect(), await t.pool.connect()];
    spare.release();
    try {
      await holder.query("BEGIN; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE");
      const started = performance.now();
      await expect(urgentWaiting(t.pool)).rejects.toThrow();
      const took = performance.now() - started;
      expect(took).toBeGreaterThanOrEqual(1_990); // the timers count whole milliseconds
      expect(took).toBeLessThan(3_000);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("as a process: one line, exit codes 0 and 1, and no id, handle, text or password", async () => {
    const [me, a, b] = [await t.account(), await t.account(), await t.account()];
    expect(await command(env())).toEqual({ code: 0, out: `${line(0, "none")}\n`, err: "" });
    const id = await t.report(a, b, { category: "self_harm", text: "MARKED_TEXT", created_at: ago(3.5) });
    // Also a preserved one, and one about the reader, older than both (F-T-051-880).
    await t.report(a, b, { category: "minor_safety", created_at: ago(9.5), preserved: true, preserved_at: ago(1),
      retain_until: ago(-9000) });
    await t.report(a, me, { category: "self_harm", created_at: ago(20.5) });
    const run = await command(env({ STAFF_ACCOUNT: me.id }));
    expect(run).toEqual({ code: 1, out: `${line(2, 9, 1)}\n`, err: "" });
    const password = new URL(t.url).password;
    expect(password).not.toBe("");
    for (const marked of [id, me.id, a.id, b.id, a.handle, b.handle, "MARKED_TEXT", password]) {
      expect(run.out + run.err).not.toContain(marked);
    }
  }, 40_000);

  it("as a process: says one fixed word and exit 2 when it could not look", async () => {
    const closed = await t.account(PHONE, "closed");
    const failed = (word: string) => ({ code: 2, out: "", err: `${word}\n` });
    const away = "postgresql://yaarian:MARKED_PASSWORD@127.0.0.1:1/yaarian"; // pragma: allowlist secret
    const cases: [Record<string, string>, string[], string][] = [
      [env(), ["x"], "usage"],
      [env(), ["--help", "x"], "usage"],
      [{ DATABASE_URL: t.url }, [], "settings_invalid"],
      [env({ DEPLOY_ENV: "MARKED_ENV" }), [], "settings_invalid"],
      [env({ STAFF_ACCOUNT: "MARKED_ACCOUNT" }), [], "settings_invalid"],
      [env({ STAFF_ACCOUNT: newOpaqueId("acct") }), [], "unknown_account"],
      [env({ STAFF_ACCOUNT: closed.id }), [], "unknown_account"],
      [env({ DATABASE_URL: away }), [], "look_failed"],
      [env({ DATABASE_URL: "MARKED_URL" }), [], "settings_invalid"],
    ];
    for (const [settings, args, word] of cases) expect(await command(settings, args)).toEqual(failed(word));
  }, 60_000);

  it("as a process: a missing table and a held lock are exit 2, the lock after the limit", async () => {
    await t.sql("ALTER TABLE reports RENAME TO reports_away");
    try {
      expect(await command(env())).toEqual({ code: 2, out: "", err: "look_failed\n" });
    } finally {
      await t.sql("ALTER TABLE reports_away RENAME TO reports");
    }
    const holder = await t.pool.connect();
    try {
      await holder.query("BEGIN; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE");
      const started = Date.now();
      expect(await command(env())).toEqual({ code: 2, out: "", err: "look_failed\n" });
      // The limit is 2 s; the rest is the start of the process.
      expect(Date.now() - started).toBeGreaterThanOrEqual(2_000);
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }, 60_000);
});
