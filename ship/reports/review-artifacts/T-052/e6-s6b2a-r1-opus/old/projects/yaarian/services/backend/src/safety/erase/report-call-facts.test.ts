// What staff see of a reported call: what its row says while that is there, and the report's own copy afterwards.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../app.js";
import { migrate } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { readReport } from "../../staff/report.js";
import { closeReport, openReport } from "../../staff/store.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { seedPracticeCall } from "../../test-practice-call.js";
import { preserveReport } from "../routes.js";

const accepted = "2026-12-24T10:21:22.123456Z";
const created = "2026-12-24T10:20:00Z";
const FACTS = ["call_kind", "call_at", "call_answered", "call_caller"] as const;
const EMPTY = [null, null, null, null];

describe.skipIf(skipDbTests)("report call facts", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let reportPool: ReturnType<typeof createAppPool>;
  let people: ReturnType<typeof callPeople>;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=Asia/Kathmandu`);
    reportPool = createAppPool(url.href);
    expect((await reportPool.query("SHOW TimeZone")).rows).toEqual([{ TimeZone: "Asia/Kathmandu" }]);
    app = buildApp({ config: suite.config, pool: reportPool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    await app?.close();
    await reportPool?.end();
    await suite?.close();
    vi.restoreAllMocks();
  });

  async function seedCall(when: string | null, kind: "friend" | "practice" = "friend") {
    const [caller, callee] = [await people.person(), await people.person()];
    if (kind === "practice") {
      const seeded = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { kind, state: "accepted" });
      return { id: seeded.callId, caller, callee };
    }
    const pair = newOpaqueId("fshp");
    const id = newOpaqueId("call");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
      [pair, ...orderedPair(caller.accountId, callee.accountId)]);
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1, $2, $3, $4, 'ended', $5, $5::timestamptz + interval '1 minute', $6)`,
    [id, pair, caller.accountId, callee.accountId, created, when]);
    return { id, caller, callee };
  }
  const report = async (by: Person, about: Person, callId: string) => {
    const reply = await people.send("POST", "/v1/reports", by,
      { callId, targetAccountId: about.accountId, context: "call", category: "other" });
    expect(reply.statusCode).toBe(204);
    return (await suite.pool.query<{ id: string }>("SELECT id FROM reports WHERE call_id = $1 AND reporter = $2",
      [callId, by.accountId])).rows[0]!.id;
  };
  // A report with no copy: from before the migration, from an older server, or put there by hand.
  const bareReport = async (by: Person, about: Person, callId: string) => {
    const id = newOpaqueId("rpt");
    await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
      VALUES ($1,$2,$3,'call','other',$4,now(),now() + interval '1 day')`, [id, by.accountId, about.accountId, callId]);
    return id;
  };
  const row = async (id: string) => (await suite.pool.query<{ row: Record<string, unknown> }>(
    "SELECT to_jsonb(r) AS row FROM reports r WHERE id = $1", [id])).rows[0]!.row;
  const rowFacts = async (id: string) => { const found = await row(id); return FACTS.map((key) => found[key]); };
  const callFacts = async (id: string) => (await suite.pool.query<{ facts: [string, string, boolean, string] }>(`SELECT
    jsonb_build_array(kind, COALESCE(accepted_at, created_at), accepted_at IS NOT NULL, caller) AS facts
    FROM calls WHERE id = $1`, [id])).rows[0]!.facts;
  const screen = async (callId: string, by: Person) => {
    const [kind, at, answered, caller] = await callFacts(callId);
    return { kind, at: new Date(at), answered, by: caller === by.accountId ? "reporter" : "reported" };
  };
  const shown = async (id: string) => {
    const result = await readReport(suite.pool, { staff: "s1" }, id, { logOpen: false });
    return result.answer === "shown" ? result.view.call : result.answer;
  };
  const removeCall = async (id: string) => {
    await suite.pool.query("DELETE FROM call_participants WHERE call_id = $1", [id]);
    return (await suite.pool.query("DELETE FROM calls WHERE id = $1", [id])).rowCount;
  };

  it("shows a call reported while it rang as accepted, while the call is there and after it is gone", async () => {
    const call = await people.friendCall("ringing");
    const kept = await report(call.callee, call.caller, call.id);
    const closed = await report(call.caller, call.callee, call.id);
    await preserveReport(suite.pool, kept);
    const staff = await suite.pool.connect();
    try {
      await staff.query("BEGIN");
      await openReport(staff, "s1", closed);
      expect(await closeReport(staff, "s1", closed, "no_breach")).toBe("closed");
      await staff.query("COMMIT");
    } finally { staff.release(); }
    expect((await people.action(call.callee, call.id, "accept")).statusCode).toBe(200);
    await people.action(call.callee, call.id, "end");
    const facts = await callFacts(call.id);
    const cases = [[kept, await screen(call.id, call.callee), await row(kept)],
      [closed, await screen(call.id, call.caller), await row(closed)]] as const;
    for (const [id, view] of cases) expect(await shown(id)).toEqual(view);
    expect(await removeCall(call.id)).toBe(1);
    for (const [id, view, before] of cases) {
      expect(await shown(id)).toEqual(view);
      expect(await rowFacts(id)).toEqual(facts);
      // Nothing else in the row changed.
      expect({ ...await row(id), ...Object.fromEntries(FACTS.map((key) => [key, before[key]])) }).toEqual(before);
    }
  });

  it.each([["friend", accepted, "callee"], ["friend", null, "callee"], ["friend", null, "caller"], ["practice", null, "caller"]] as const)(
    "copies the four facts at the report and shows the same after the call is gone (%s, %s, by the %s)",
    async (kind, when, who) => {
      const call = await seedCall(when, kind);
      const [by, about] = who === "caller" ? [call.caller, call.callee] : [call.callee, call.caller];
      const id = await report(by, about, call.id);
      expect(await rowFacts(id)).toEqual(await callFacts(call.id));
      const view = await screen(call.id, by);
      expect(await shown(id)).toEqual(view);
      expect(await removeCall(call.id)).toBe(1);
      expect(await shown(id)).toEqual(view);
    });

  it("keeps what a report copied when the call is deleted while the report is under way", async () => {
    const call = await seedCall(accepted);
    const view = await screen(call.id, call.callee);
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      // The report's INSERT waits here for its call reference, after it has read the call.
      await holder.query("SELECT 1 FROM call_refs WHERE id = $1 FOR UPDATE", [call.id]);
      const { pid } = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0];
      const sent = report(call.callee, call.caller, call.id);
      await expect.poll(async () => (await suite.pool.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows[0].n).toBe(1);
      expect(await removeCall(call.id)).toBe(1);
      await holder.query("COMMIT");
      expect(await shown(await sent)).toEqual(view);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("lets a call go that a report of other people names, and leaves that report empty", async () => {
    const call = await seedCall(accepted);
    const id = await bareReport(await people.person(), await people.person(), call.id);
    await expect(removeCall(call.id)).resolves.toBe(1);
    expect(await rowFacts(id)).toEqual(EMPTY);
  });

  it("shows a report without a copy from the call, and gives it the copy when the call goes", async () => {
    const call = await seedCall(accepted);
    const gone = newOpaqueId("call");
    await suite.pool.query("INSERT INTO call_refs (id) VALUES ($1)", [gone]);
    await suite.pool.query(`DROP TRIGGER IF EXISTS calls_keep_reported_facts ON calls;
      DROP FUNCTION IF EXISTS keep_reported_call_facts; DROP INDEX IF EXISTS reports_call_id;
      ALTER TABLE reports DROP COLUMN call_kind, DROP COLUMN call_at, DROP COLUMN call_answered, DROP COLUMN call_caller;
      DELETE FROM schema_migrations WHERE filename = '043_report_call_facts.sql'`);
    const before = await bareReport(call.callee, call.caller, call.id);
    const lost = await bareReport(call.callee, call.caller, gone);
    await migrate(suite.pool);
    // As an older server writes one on the migrated database.
    const after = await bareReport(call.caller, call.callee, call.id);
    const facts = await callFacts(call.id);
    const cases = [[before, await screen(call.id, call.callee)], [after, await screen(call.id, call.caller)]] as const;
    for (const [id, view] of cases) {
      expect(await rowFacts(id)).toEqual(EMPTY);
      expect(await shown(id)).toEqual(view);
    }
    // A call that no report names goes as before.
    expect(await removeCall((await seedCall(null)).id)).toBe(1);
    expect(await removeCall(call.id)).toBe(1);
    for (const [id, view] of cases) {
      expect(await shown(id)).toEqual(view);
      expect(await rowFacts(id)).toEqual(facts);
    }
    expect(await shown(lost)).toBe("not_stored");
    expect(await rowFacts(lost)).toEqual(EMPTY);
    for (const set of ["call_answered = NULL", "call_id = NULL", "call_caller = 'nonparticipant'"]) {
      await expect(suite.pool.query(`UPDATE reports SET ${set} WHERE id = $1`, [before]))
        .rejects.toMatchObject({ code: "23514", constraint: "reports_call_facts_check" });
    }
  });
});
