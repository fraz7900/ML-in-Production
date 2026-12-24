// T-041 S5a (design t041-s5-design.md sections 4 and 8): what endLiveCall writes and sends for each cause, when a room is
// closed behind the commit, and what the block route does with it. The twin test is calls-end-twin.test.ts.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { endLiveCall, type EndOptions } from "./calls/end.js";
import { finishCall, lockCall, type CallRow } from "./calls/routes.js";
import { transact } from "./db.js";
import type { Deliver } from "./delivery.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-041 S5a one way to end a call (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
  }, 20_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 20_000);

  const row = async (id: string) => (await suite.pool.query<{ state: string; end_kind: string | null; ended_at: Date | null }>(
    "SELECT state, end_kind, ended_at FROM calls WHERE id = $1", [id])).rows[0]!;
  const cleanups = async (id: string) => (await suite.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [id])).rowCount;

  // One transaction on the locked call; what it queued for after the commit is collected here instead of being run.
  async function locked(id: string, act: (db: PoolClient, deliver: Deliver, services: Services, call: CallRow, now: Date) => Promise<unknown>) {
    const jobs: Array<() => unknown> = [];
    const required: Array<() => unknown> = [];
    const sent: unknown[] = [];
    const deliver: Deliver = Object.assign((accounts: string[], run: (account: string) => void | Promise<void>) => {
      jobs.push(...accounts.map((account) => () => run(account)));
    }, { required: (action: () => unknown) => { required.push(action); } });
    const services = { pool: suite.pool, config: suite.config, delivery: {
      event: async (_accounts: string[], body: unknown) => { sent.push(body); },
      standard: (_account: string, payload: unknown) => { sent.push(payload); },
    } } as unknown as Services;
    await transact(suite.pool, async (db) => {
      const { call, now } = await lockCall(db, id);
      await act(db, deliver, services, call, now);
    });
    for (const job of jobs) await job();
    return { sent, closes: required.length };
  }
  const end = (id: string, options: EndOptions, earlier = 0) => locked(id, (db, deliver, services, call, now) =>
    endLiveCall(db, deliver, services, call, new Date(now.getTime() - earlier), options));
  const calls = {
    ringing: () => people.friendCall("ringing"),
    accepted: () => people.friendCall("accepted"),
    practice: () => people.practiceCall(),
    "ring run out": async () => { const call = await people.friendCall("ringing"); await people.ringOut(suite.pool, call.id); return call; },
    "past its end": () => people.practiceCall({ createdAt: new Date(Date.now() - 120_000), acceptedAt: new Date(Date.now() - 90_000),
      plannedEndAt: new Date(Date.now() - 1_000) }),
  };
  // D-364 (a): a staff cause ends the call as the act of the person concerned would; a switched-off kind concerns nobody.
  it.each([
    ["ringing", "callee", "declined", null, { type: "call.declined" }],
    ["ringing", "caller", "cancelled", null, { type: "call.cancelled" }],
    ["ringing", null, "ended", null, { type: "call.ended", reason: "ended" }],
    ["practice", "callee", "ended", "staff", { type: "call.ended", reason: "hangup" }],
    ["practice", null, "ended", "staff", { type: "call.ended", reason: "ended" }],
  ] as const)("a staff cause on a %s call, concerning %s: %s", async (kind, who, state, endKind, event) => {
    const call = await calls[kind]();
    const { sent } = await end(call.id, { cause: "staff", by: who ? call[who].accountId : null, closeRoom: "now" });
    expect(await row(call.id)).toMatchObject({ state, end_kind: endKind });
    expect(sent).toEqual([{ ...event, callId: call.id }, { ...event, callId: call.id }]);
  });

  it.each(["ringing", "accepted", "practice", "ring run out", "past its end"] as const)(
    "closeRoom: a %s call keeps its clean-up record, and only `now` closes behind the commit", async (kind) => {
      for (const closeRoom of ["now", "later"] as const) {
        const call = await calls[kind]();
        const { closes } = await end(call.id, { cause: "hangup", by: call.caller.accountId, closeRoom });
        expect([closeRoom, closes, await cleanups(call.id)]).toEqual([closeRoom, closeRoom === "now" ? 1 : 0, 1]);
      }
    });

  it.each(["now", "later"] as const)("a ring that runs out between the look and the write is expired, one missed call (%s)",
    async (closeRoom) => {
      const call = await calls["ring run out"]();
      const { sent, closes } = await end(call.id, { cause: "hangup", by: call.caller.accountId, closeRoom }, 600_000);
      expect((await row(call.id)).state).toBe("expired");
      expect([closes, await cleanups(call.id)]).toEqual([closeRoom === "now" ? 1 : 0, 1]);
      expect(sent.map((body) => (body as { type?: string; kind?: string }).type ?? (body as { kind: string }).kind))
        .toEqual(["call.expired", "call.expired", "call.missed"]);
    });

  it("finishCall without a cause records a practice call as lost", async () => {
    const call = await calls.practice();
    await locked(call.id, (db, deliver, services, fresh) => finishCall(db, deliver, services, fresh, "ended"));
    expect(await row(call.id)).toMatchObject({ state: "ended", end_kind: "lost" });
  });

  it.each(["cancel", "decline"] as const)("%s of a ring that runs out under the request still answers 409 ring_expired", async (name) => {
    const call = await calls.ringing();
    await suite.pool.query("UPDATE calls SET ring_expires_at = clock_timestamp() + interval '1 second' WHERE id = $1", [call.id]);
    const reply = await people.whileHeld((db) => db.query("LOCK TABLE calls IN SHARE ROW EXCLUSIVE MODE"),
      () => people.action(name === "cancel" ? call.caller : call.callee, call.id, name),
      () => expect.poll(async () => (await suite.pool.query("SELECT 1 FROM calls WHERE id = $1 AND ring_expires_at <= clock_timestamp()",
        [call.id])).rowCount, { timeout: 5_000 }).toBe(1));
    expect([reply.statusCode, reply.json()]).toEqual([409, { error: "ring_expired" }]);
    expect((await row(call.id)).state).toBe("expired");
  });

  // Design test 3. On a ring the second expiry in endLiveCall hides a missing first one; on an accepted call it does not.
  it.each([["ringing", { state: "cancelled", end_kind: null }], ["accepted", { state: "ended", end_kind: null }],
    ["practice", { state: "ended", end_kind: "blocked" }], ["ring run out", { state: "expired", end_kind: null }],
    ["past its end", { state: "ended", end_kind: "time_up" }]] as const)("a block on a %s call records it", async (kind, expected) => {
    const call = await calls[kind]();
    expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
    const stored = await row(call.id);
    expect(stored).toMatchObject(expected);
    expect(stored.ended_at === null).toBe(expected.end_kind === null);
  });

  const talkRequest = async (from: Person, to: Person, minutesOld = 1, status = "pending") => {
    const id = newOpaqueId("treq");
    await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key,
      created_at, expires_at, status, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $5,
      now() - $4 * interval '1 minute', now() - $4 * interval '1 minute' + interval '5 minutes', $6::text,
      CASE WHEN $6::text <> 'pending' THEN now() END)`, [id, from.accountId, to.accountId, minutesOld, randomUUID(), status]);
    return id;
  };
  const stored = async (ids: string[]) => (await suite.pool.query<{ status: string; closed_at: Date | null }>(
    "SELECT status, closed_at FROM talk_requests WHERE id = ANY($1) ORDER BY id", [ids])).rows;

  // An age below zero: the request is stamped after the block, as after a clock step.
  it.each([["the other's", 1, "withdrawn_block"], ["an overdue", 10, "expired"], ["the blocker's own", 1, "withdrawn_block"],
    ["a future-stamped", -1, "withdrawn_block"]] as const)("a block ends %s talk request of the pair", async (which, age, status) => {
    const [a, b] = [await people.person(), await people.person()];
    const [from, to] = which === "the blocker's own" ? [a, b] : [b, a];
    const id = await talkRequest(from, to, age);
    expect((await people.block(a, b)).statusCode).toBe(204);
    expect(await stored([id])).toEqual([{ status, closed_at: expect.any(Date) }]);
  });

  it("a block leaves the pair's closed talk request and both people's requests with third people as they were", async () => {
    const [a, b, c, d] = [await people.person(), await people.person(), await people.person(), await people.person()];
    const e = await people.person(); // A person has one open request at a time (migration 031).
    const others = [await talkRequest(a, c), await talkRequest(d, a), await talkRequest(b, c), await talkRequest(e, b),
      await talkRequest(b, a, 1, "declined")];
    const before = await stored(others);
    expect((await people.block(a, b)).statusCode).toBe(204);
    expect(await stored(others)).toEqual(before);
  });
});
