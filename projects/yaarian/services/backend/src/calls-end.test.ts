// T-041 S5a (design t041-s5-design.md sections 4 and 8): what endLiveCall writes and sends for each cause, when a room is
// closed behind the commit, and what the block route does with it. The twin test is calls-end-twin.test.ts.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { endLiveCall, type EndOptions } from "./calls/end.js";
import { lockCall } from "./calls/routes.js";
import { transact } from "./db.js";
import type { Deliver } from "./delivery.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { callPeople } from "./test-call-ends.js";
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

  // One transaction with endLiveCall; what it queued for after the commit is collected here instead of being run.
  async function end(id: string, options: EndOptions, earlier = 0) {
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
      await endLiveCall(db, deliver, services, call, new Date(now.getTime() - earlier), options);
    });
    for (const job of jobs) await job();
    return { sent, closes: required.length };
  }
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

  it("a ring that runs out between the look at it and the write is expired, with one missed call", async () => {
    const call = await calls["ring run out"]();
    const { sent } = await end(call.id, { cause: "hangup", by: call.caller.accountId, closeRoom: "now" }, 600_000);
    expect((await row(call.id)).state).toBe("expired");
    expect(sent.map((body) => (body as { type?: string; kind?: string }).type ?? (body as { kind: string }).kind))
      .toEqual(["call.expired", "call.expired", "call.missed"]);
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

  it("a block ends the open talk request of the pair: withdrawn, or expired when its time was over", async () => {
    for (const [age, status] of [[1, "withdrawn_block"], [10, "expired"]] as const) {
      const [a, b] = [await people.person(), await people.person()];
      const id = newOpaqueId("treq");
      await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key,
        created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $5,
        now() - $4 * interval '1 minute', now() - $4 * interval '1 minute' + interval '5 minutes')`, [id, b.accountId, a.accountId, age, randomUUID()]);
      await people.block(a, b);
      expect((await suite.pool.query("SELECT status, closed_at IS NOT NULL AS closed FROM talk_requests WHERE id = $1", [id])).rows)
        .toEqual([{ status, closed: true }]);
    }
  });
});
