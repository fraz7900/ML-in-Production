import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../app.js";
import { migrate } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { readReport } from "../../staff/report.js";
import { callPeople } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";

const accepted = "2026-12-24T10:21:22.123456Z";
const created = "2026-12-24T10:20:00Z";
const copy = "to_jsonb(r) AS facts, (to_jsonb(r)->>'call_at')::timestamptz";

describe.skipIf(skipDbTests)("report call facts", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let reportPool: ReturnType<typeof createAppPool>;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options")} -c TimeZone=Asia/Kathmandu`);
    reportPool = createAppPool(url.href);
    expect((await reportPool.query("SHOW TimeZone")).rows).toEqual([{ TimeZone: "Asia/Kathmandu" }]);
    app = buildApp({ config: suite.config, pool: reportPool, redisPrefix: suite.redisPrefix, media: idleMedia });
  });
  afterAll(async () => {
    await app?.close();
    await reportPool?.end();
    await suite?.close();
    vi.restoreAllMocks();
  });

  async function seedCall(when: string | null) {
    const people = callPeople(app, suite.pool);
    const [reporter, target] = [await people.person(), await people.person()];
    const pair = newOpaqueId("fshp");
    const id = newOpaqueId("call");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
      [pair, ...orderedPair(reporter.accountId, target.accountId)]);
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1, $2, $3, $4, 'ended', $5, $5::timestamptz + interval '1 minute', $6)`,
    [id, pair, target.accountId, reporter.accountId, created, when]);
    return { people, id, reporter, target };
  }

  it.each([accepted, null])("stores all four facts and shows them after call removal (%s)", async (when) => {
    const { people, id, reporter, target } = await seedCall(when);
    const response = await people.send("POST", "/v1/reports", reporter,
      { callId: id, targetAccountId: target.accountId, context: "call", category: "other" });
    expect(response.statusCode).toBe(204);
    const { rows: [report] } = await suite.pool.query(`SELECT id, ${copy} = $2::timestamptz AS exact
      FROM reports r WHERE call_id = $1`, [id, when ?? created]);
    expect(report).toMatchObject({ exact: true, facts: { call_kind: "friend", call_answered: when !== null, call_caller: target.accountId } });
    const read = async () => {
      const result = await readReport(suite.pool, { staff: "s1" }, report.id, { logOpen: false });
      return result.answer === "shown" ? result.view.call : result.answer;
    };
    const facts = { kind: "friend", at: new Date(when ?? created), answered: when !== null, by: "reported" };
    expect(await read()).toEqual(facts);
    await suite.pool.query("DELETE FROM calls WHERE id = $1", [id]);
    expect(await read()).toEqual(facts);
  });

  it("backfills legacy calls and leaves reports with only a call reference intact", async () => {
    const { id, reporter, target } = await seedCall(accepted);
    const missing = newOpaqueId("call");
    await suite.pool.query("INSERT INTO call_refs (id) VALUES ($1)", [missing]);
    await suite.pool.query(`ALTER TABLE reports DROP COLUMN IF EXISTS call_kind, DROP COLUMN IF EXISTS call_at,
      DROP COLUMN IF EXISTS call_answered, DROP COLUMN IF EXISTS call_caller;
      DELETE FROM schema_migrations WHERE filename = '043_report_call_facts.sql'`);
    for (const call of [id, missing]) {
      await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
        VALUES ($1,$2,$3,'call','other',$4,now(),now() + interval '1 day')`,
      [newOpaqueId("rpt"), reporter.accountId, target.accountId, call]);
    }
    await migrate(suite.pool);
    const { rows } = await suite.pool.query(`SELECT call_id, ${copy} = $3::timestamptz AS exact
      FROM reports r WHERE call_id IN ($1,$2)`, [id, missing, accepted]);
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ call_id: id, exact: true, facts: expect.objectContaining({
        call_kind: "friend", call_answered: true, call_caller: target.accountId,
      }) }),
      expect.objectContaining({ call_id: missing, facts: expect.objectContaining({
        call_kind: null, call_at: null, call_answered: null, call_caller: null,
      }) }),
    ]));
    for (const set of ["call_answered = NULL", "call_id = NULL", "call_caller = 'nonparticipant'"]) {
      await expect(suite.pool.query(`UPDATE reports SET ${set} WHERE call_id = $1`, [id]))
        .rejects.toMatchObject({ code: "23514", constraint: "reports_call_facts_check" });
    }
  });
});
