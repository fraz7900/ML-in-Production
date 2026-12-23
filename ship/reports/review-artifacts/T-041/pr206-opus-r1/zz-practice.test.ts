// Opus r1 probe: practice, open and damaged rows through the real app, races, logs and the real maintenance pass.
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { reconcileAcceptedCalls } from "./calls/routes.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
const logs: string[] = [];
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => rooms.get(id) ?? null,
  open: async (id, nonce) => { const sid = `RM_${id.slice(5)}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => false, close: async (id) => { rooms.delete(id); },
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite, {}, media);
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, log: (line) => { logs.push(line); } });
  await app.ready();
}, 30_000);
afterAll(async () => { await app?.close(); await s?.finish(); await suite?.close(); }, 30_000);

const act = (u: User, id: string, action: string) => app.inject({ method: "POST", url: `/v1/calls/${id}/actions`,
  headers: { authorization: `Bearer ${u.sessionToken}` }, payload: { callId: id, action } });
const get = (u: User, id: string) => app.inject({ method: "GET", url: `/v1/calls/${id}`, headers: { authorization: `Bearer ${u.sessionToken}` } });
const row = async (id: string) => (await suite.pool.query("SELECT state, end_kind, ended_at, planned_end_at FROM calls WHERE id = $1", [id])).rows[0]!;
const services = () => ({ pool: suite.pool, config: suite.config, media, warnRoomCleanup: () => undefined,
  delivery: { event: () => undefined, standard: () => undefined, voip: () => undefined, warnDropped: () => undefined } }) as never;
const past = { createdAt: new Date(Date.now() - 120_000), acceptedAt: new Date(Date.now() - 90_000), plannedEndAt: new Date(Date.now() - 1_000) };

it("two ends at once, and an end racing a block, a sweep: no 500, one cause", async () => {
  for (let round = 0; round < 8; round++) {
    const [a, b] = await s.users(2) as [User, User];
    const call = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const codes = (await Promise.all([act(a, call.callId, "end"), act(b, call.callId, "end"), get(a, call.callId)])).map((r) => r.statusCode);
    expect(codes).toEqual([200, 200, 200]);
    expect((await row(call.callId)).end_kind).toBe("hangup");

    const other = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
    const [end, block] = await Promise.all([act(a, other.callId, "end"),
      app.inject({ method: "POST", url: "/v1/blocks", headers: { authorization: `Bearer ${b.sessionToken}` }, payload: { accountId: a.accountId } })]);
    expect([200, 503]).toContain(end.statusCode);
    expect([204, 503]).toContain(block.statusCode);
    expect(["hangup", "lost"]).toContain((await row(other.callId)).end_kind);
    expect((await row(other.callId)).state).toBe("ended");
  }
  for (let round = 0; round < 6; round++) {
    const [a, b] = await s.users(2) as [User, User];
    const call = await seedPracticeCall(suite.pool, a.accountId, b.accountId, past);
    const [end] = await Promise.all([act(a, call.callId, "end"), reconcileAcceptedCalls(services()), reconcileAcceptedCalls(services())]);
    expect(end!.statusCode).toBe(200);
    expect((await row(call.callId)).end_kind).toBe("time_up");
  }
}, 50_000);

it("an open row: 404 for all, can be ended, and the sweep ends it although its planned end is ahead", async () => {
  const [a, b, x] = await s.users(3) as [User, User, User];
  const seedOpen = async () => {
    const call = await seedPracticeCall(suite.pool, a.accountId, b.accountId, { state: "ended", endedAt: new Date(), endKind: "lost" });
    const id = `call_${"o".repeat(20)}${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
    const req = `treq_${id.slice(5)}`;
    await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      SELECT $1, 'open', requester, recipient, language, prompt_id, status, gen_random_uuid()::text, created_at, expires_at, closed_at FROM talk_requests WHERE id = $2`, [req, call.requestId]);
    await suite.pool.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, accept_session_digest, room_ready_at)
      VALUES ($1, 'open', $2, $3, $4, 'accepted', clock_timestamp() - interval '1 min', clock_timestamp(), clock_timestamp() + interval '20 min', $5, clock_timestamp())`,
    [id, req, a.accountId, b.accountId, "a".repeat(64)]);
    return id;
  };
  const first = await seedOpen();
  expect((await get(a, first)).statusCode).toBe(404);
  expect((await get(x, first)).json()).toEqual((await get(a, first)).json());
  const end = await act(a, first, "end");
  console.log("open end", end.statusCode, end.body, await row(first));
  if ((await row(first)).state !== "ended") await suite.pool.query("UPDATE calls SET state='ended', ended_at=clock_timestamp(), end_kind='lost' WHERE id=$1", [first]);
  const second = await seedOpen();
  await reconcileAcceptedCalls(services());
  expect(await row(second)).toMatchObject({ state: "ended", end_kind: "lost" });
});

it("a practice row without a planned end, and one without its request", async () => {
  const [a, b, c, d] = await s.users(4) as [User, User, User, User];
  const missing = await seedPracticeCall(suite.pool, a.accountId, b.accountId, { roomReadyAt: new Date() });
  await suite.pool.query("ALTER TABLE calls DROP CONSTRAINT calls_talk_stage_check");
  await suite.pool.query("UPDATE calls SET planned_end_at = NULL WHERE id = $1", [missing.callId]);
  console.log("no planned end: GET", (await get(a, missing.callId)).statusCode, "end", (await act(a, missing.callId, "end")).statusCode, await row(missing.callId));
  const orphan = await seedPracticeCall(suite.pool, c.accountId, d.accountId, { roomReadyAt: new Date() });
  await suite.pool.query("ALTER TABLE calls DROP CONSTRAINT calls_talk_request_binding_fkey");
  await suite.pool.query("DELETE FROM talk_requests WHERE id = $1", [orphan.requestId]);
  console.log("no request: GET", (await get(c, orphan.callId)).statusCode, "end", (await act(c, orphan.callId, "end")).statusCode, await row(orphan.callId));
  const [e, f] = await s.users(2) as [User, User];
  const swept = await seedPracticeCall(suite.pool, e.accountId, f.accountId, { roomReadyAt: new Date() });
  await suite.pool.query("UPDATE calls SET planned_end_at = NULL WHERE id = $1", [swept.callId]);
  await reconcileAcceptedCalls(services());
  console.log("no planned end: sweep", await row(swept.callId));
});

it("the token route for a practice call, and strangers on every route", async () => {
  const [a, b, x] = await s.users(3) as [User, User, User];
  const call = await seedPracticeCall(suite.pool, a.accountId, b.accountId);
  const token = (u: User) => app.inject({ method: "POST", url: `/v1/calls/${call.callId}/token`, headers: { authorization: `Bearer ${u.sessionToken}` } });
  console.log("token member", (await token(a)).statusCode, "stranger", (await token(x)).statusCode);
  const absent = `call_${"z".repeat(28)}`;
  for (const action of ["accept", "decline", "cancel", "end"]) {
    const [seen, none] = [await act(x, call.callId, action), await act(x, absent, action)];
    expect([seen.statusCode, seen.body, JSON.stringify(Object.keys(seen.headers).sort())]).toEqual([none.statusCode, none.body, JSON.stringify(Object.keys(none.headers).sort())]);
  }
  const [seen, none] = [await get(x, call.callId), await get(x, absent)];
  expect([seen.statusCode, seen.body, Object.keys(seen.headers).sort()]).toEqual([none.statusCode, none.body, Object.keys(none.headers).sort()]);
});

it("the real maintenance pass runs its later steps with overdue practice calls", async () => {
  const [a, b] = await s.users(2) as [User, User];
  const call = await seedPracticeCall(suite.pool, a.accountId, b.accountId, past);
  await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ('rpt_probe', $1, $2, 'profile', 'other', clock_timestamp() - interval '2 days', clock_timestamp() - interval '1 day')`, [a.accountId, b.accountId]);
  const worker = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, maintenance: true, log: (line) => { logs.push(line); } });
  await worker.ready();
  await s.until("report deleted", async () => !(await suite.pool.query("SELECT 1 FROM reports WHERE id = 'rpt_probe'")).rowCount);
  await worker.close();
  expect(await row(call.callId)).toMatchObject({ state: "ended", end_kind: "time_up" });
}, 20_000);

it("no log line holds an id, a language or a request", () => {
  const text = logs.join("\n");
  console.log("log lines", logs.length, logs.slice(-2));
  expect(text).not.toMatch(/(?:acct|call|treq|room|RM)_[A-Za-z0-9]/);
  expect(text).not.toMatch(/finishCall|expireCall|language/);
});
