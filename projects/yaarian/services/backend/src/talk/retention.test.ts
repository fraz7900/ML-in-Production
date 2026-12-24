// T-041 S6f (design section 12, D-470): old practice requests are deleted, and nothing that still matters with them.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { idleMedia, PairLockScenario, type User } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { capturedLog } from "../test-log-lines.js";
import { seedPracticeCall } from "../test-practice-call.js";
import { deleteOldTalkRequests } from "./retention.js";

const ENDINGS = ["cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block", "withdrawn_closed",
  "withdrawn_staff", "withdrawn_switch"];

it("keeps requests 24 hours, and refuses a server that is set to less than that or to more than 48", () => {
  const hours = (value?: string) => readConfig({ DEPLOY_ENV: "test", TALK_REQUEST_RETENTION_HOURS: value }).TALK_REQUEST_RETENTION_HOURS;
  expect([hours(), hours("48")]).toEqual([24, 48]);
  expect(() => hours("23")).toThrow();
  expect(() => hours("49")).toThrow();
});

describe.skipIf(skipDbTests)("deleting old practice requests (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let scenarios = 0;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(async () => {
    await run("DELETE FROM calls; DELETE FROM talk_requests");
    s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` });
  });
  afterEach(async () => { await s.finish(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  // A request that ended `ago` before now and was made then or at `made`; `pending` has not ended.
  async function stored(from: User, to: User, ago: string, status = "cancelled", held = false, key: string = randomUUID(),
    made = ago) {
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now() - $8::interval, now() - $8::interval + interval '1 minute',
      CASE WHEN $4::text <> 'pending' THEN now() - $7::interval END)`,
    id, from.accountId, to.accountId, status, held, key, ago, made);
    return id;
  }
  const left = async () => (await run("SELECT id FROM talk_requests")).rows.map((row) => row.id as string).sort();
  const pass = () => deleteOldTalkRequests(suite.pool, 24);
  const ask = (from: User, to: User, key: string = randomUUID()) => s.send(s.role("ask"), "POST", "/v1/talk-requests", from,
    { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: key });
  const cancel = (who: User, id: string) => s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who,
    { requestId: id, action: "cancel" });

  it("deletes every kind of ending after 24 hours and not a moment before, held ones too", async () => {
    const [a, b] = await people(2);
    const kept = [];
    for (const status of ENDINGS) {
      for (const held of [false, true]) {
        await stored(a!, b!, "24 hours", status, held);
        kept.push(await stored(a!, b!, "23 hours 59 minutes 50 seconds", status, held));
      }
    }
    // Made more than 24 hours ago, ended less: the time counts from the end.
    kept.push(await stored(a!, b!, "23 hours 59 minutes", "cancelled", false, randomUUID(), "24 hours 3 minutes"));
    await pass();
    expect(await left()).toEqual(kept.sort());
  });

  it("never deletes a pending request, nor an accepted one with its call, however old", async () => {
    const [a, b] = await people(2);
    const at = new Date(Date.now() - 3 * 86_400_000);
    const call = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId,
      { createdAt: at, acceptedAt: at, plannedEndAt: new Date(at.getTime() + 60_000), state: "ended", endedAt: at,
        endKind: "hangup" });
    const pending = await stored(a!, b!, "3 days", "pending");
    await pass();
    expect(await left()).toEqual([call.requestId, pending].sort());
  });

  it("leaves the daily limits and the repeat of a create as they were", async () => {
    const [a, b, c] = await people(3);
    const key = randomUUID();
    await stored(a!, b!, "23 hours 59 minutes", "declined", false, key);
    await stored(a!, b!, "23 hours 59 minutes");
    const seen = async () => [await ask(a!, b!), await ask(a!, b!, key)].map((r) => [r.statusCode, r.body]);
    const before = await seen();
    expect(before.map(([status]) => status)).toEqual([429, 200]);
    await pass();
    expect(await seen()).toEqual(before);
    for (let i = 0; i < 18; i += 1) await stored(a!, c!, "23 hours 59 minutes");
    await pass();
    expect((await ask(a!, b!)).json()).toEqual({ error: "day_limit" });
  });

  it("takes ten portions of a hundred in one pass, and the rest in the next", async () => {
    const [a, b] = await people(2);
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at, closed_at) SELECT 'treq_' || lpad(n::text, 22, '0'), 'practice', $1, $2, 'en',
      'practice_short', 'cancelled', gen_random_uuid()::text, now() - interval '2 days',
      now() - interval '2 days' + interval '1 minute', now() - interval '2 days' FROM generate_series(1, 1250) AS n`,
    a!.accountId, b!.accountId);
    await pass();
    expect((await left()).length).toBe(250);
    await pass();
    expect(await left()).toEqual([]);
  });

  it("waits for nobody, and meets creates and repeated endings without harm", async () => {
    const [a, b] = await people(2);
    const held = await stored(a!, b!, "2 days");
    await stored(a!, b!, "2 days");
    const holder = await s.hold(s.role("holder"), [["SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE", [held]]]);
    await pass();
    expect(await left()).toEqual([held]);
    await holder.release();
    for (let round = 0; round < 8; round += 1) {
      const old = await stored(a!, b!, "2 days");
      const [made, ended] = await Promise.all([ask(b!, a!), cancel(a!, old), pass()]);
      expect([made.statusCode, [200, 404].includes(ended.statusCode)]).toEqual([201, true]);
      expect((await cancel(b!, made.json().id as string)).statusCode).toBe(200);
      await run("DELETE FROM talk_requests");
    }
  });

  it("answers 404 to an ending whose request was deleted while it waited", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!, "2 days");
    const holder = await s.hold(s.role("holder"),
      [["SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [a!.accountId]]]);
    const role = s.role("act");
    const acting = await s.park(role, () => cancel(a!, id));
    await pass();
    await holder.release();
    const reply = await acting.promise;
    expect([reply.statusCode, reply.json()]).toEqual([404, { error: "not_found" }]);
  });

  it.each([["talk_requests", "talk_delete_failed"], ["reports", "internal"]])(
    "keeps the rest of the maintenance pass working when deleting from %s fails", async (table, word) => {
      const [a, b] = await people(2);
      await stored(a!, b!, "3 days");
      const young = await stored(a!, b!, "30 hours"); // the server below keeps requests for 48
      const report = () => run(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
        VALUES ($1, $2, $3, 'profile', 'spam', now() - interval '31 days', now() - interval '1 day')`,
      randomUUID(), a!.accountId, b!.accountId);
      const reports = async () => (await run("SELECT id FROM reports")).rowCount;
      await report();
      await run(`CREATE FUNCTION test_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no'; END $$;
        CREATE TRIGGER test_no_delete BEFORE DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION test_no_delete()`);
      const logged = capturedLog();
      const lines: string[] = [];
      const app = buildApp({ ...suite, config: { ...suite.config, TALK_REQUEST_RETENTION_HOURS: 48 }, media: idleMedia, maintenance: true,
        log: (line) => { lines.push(line); logged.log(line); } });
      try {
        await app.ready();
        await expect.poll(() => lines.join(""), { timeout: 10_000 }).toContain(`"${word}"`);
        if (table === "reports") {
          await expect.poll(left, { timeout: 10_000 }).toEqual([young]);
        } else {
          await report(); // a later pass still does its work
          await expect.poll(reports, { timeout: 10_000 }).toBe(0);
        }
      } finally {
        await app.close();
        await run(`DROP TRIGGER test_no_delete ON ${table}; DROP FUNCTION test_no_delete()`);
        await run("DELETE FROM reports");
      }
    });

  // The foreign key allows a call only on an accepted request. Without it and the guard, a wrong state can be made.
  it("leaves a request that a call refers to, whatever its state says, and deletes the others", async () => {
    const [a, b] = await people(2);
    const at = new Date(Date.now() - 3 * 86_400_000);
    const call = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId,
      { createdAt: at, acceptedAt: at, plannedEndAt: new Date(at.getTime() + 60_000), state: "ended", endedAt: at,
        endKind: "hangup" });
    await run(`ALTER TABLE calls DROP CONSTRAINT calls_talk_request_binding_fkey;
      ALTER TABLE talk_requests DISABLE TRIGGER talk_requests_guard`);
    await run("UPDATE talk_requests SET status = 'cancelled' WHERE id = $1", call.requestId);
    await stored(a!, b!, "2 days");
    await pass();
    expect(await left()).toEqual([call.requestId]);
  });
});
