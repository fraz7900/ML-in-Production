// T-052 E6 T2: a friend call is known to a viewer only while their pair is open, or if it ended at or after the erase line.
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { expireRingingCalls } from "./calls/routes.js";
import { lockPairKeys } from "./db.js";
import { Delivery } from "./delivery.js";
import { orderedPair } from "./friends.js";
import { HttpError } from "./http.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { callKnownSql } from "./safety/erase/ended.js";
import type { Services } from "./services.js";
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";

const doors = ["read", "action", "token"] as const;
type Door = typeof doors[number];
type Side = "caller" | "callee";
const both: Side[] = ["caller", "callee"];
const missing = [404, '{"error":"not_found"}'];
const wire = (reply: { statusCode: number; body: string }) => [reply.statusCode, reply.body];
// An ended call that is still known: it is read, a repeated end answers, and it gets no token.
const known = [200, 200, 403];
const unknown = [404, 404, 404];

describe.skipIf(skipDbTests)("T2 old friend calls", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let media: Media;
  let asked: string[] = [];
  const sentRings = new Set<string>();
  const rate = vi.spyOn(RateLimiter.prototype, "check");
  beforeAll(async () => {
    rate.mockResolvedValue();
    suite = await isolatedDatabase();
    const probe: Media["probe"] = async (id) => (await suite.pool.query<{ nonce: string; sid: string }>(
      "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1 AND room_nonce IS NOT NULL", [id])).rows[0] ?? null;
    // Every request to LiveKit is noted.
    media = Object.fromEntries(Object.entries({ ...idleMedia, probe }).map(([name, run]) => [name, (...args: unknown[]) => {
      asked = [...asked, name];
      return (run as (...all: unknown[]) => unknown)(...args);
    }])) as unknown as Media;
    app = buildApp({ ...suite, media, config: { ...suite.config, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 },
      push: { standard: () => undefined, voip: (_account, payload) => { sentRings.add(payload.callId); } } });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    try { await app?.close(); } finally { await suite?.close(); }
  });
  // Each test starts with the line where the job keeps it, not where the last test left it.
  beforeEach(async () => { await line("clock_timestamp() - interval '48 hours'"); });

  const knock = (door: Door, by: Person, id: string) => door === "read" ? people.send("GET", `/v1/calls/${id}`, by)
    : door === "action" ? people.action(by, id, "end") : people.send("POST", `/v1/calls/${id}/token`, by);
  const answers = async (by: Person, id: string) =>
    [await knock("read", by, id), await knock("action", by, id), await knock("token", by, id)];
  const statuses = async (by: Person, id: string) => (await answers(by, id)).map((reply) => reply.statusCode);
  const line = (sql: string, args: unknown[] = []) => suite.pool.query(`UPDATE erase_line SET line = ${sql} WHERE id = 1`, args);
  // A pair that ended a moment ago by the clock: only the line says whether that counts as 47 or as 49 hours.
  const at47 = () => line("clock_timestamp() - interval '1 hour'");
  const at49 = () => line("clock_timestamp() + interval '1 hour'");
  const remove = (friendshipId: string, ago = "0 hours") => suite.pool.query(
    "UPDATE friendships SET removed_at = clock_timestamp() - $2::interval WHERE id = $1", [friendshipId, ago]);
  const suspend = (who: Person) => suite.pool.query(
    "UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [who.accountId]);
  const lift = (who: Person) => suite.pool.query(
    "UPDATE accounts SET status = 'active', status_reason = NULL WHERE id = $1", [who.accountId]);
  const deletion = async (who: Person) => expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
  const hungUp = async () => {
    const call = await people.friendCall("accepted");
    expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
    return { ...call, friendshipId: call.friendshipId! };
  };

  const ends: Array<[string, (call: TestCall) => Promise<unknown>, Side[]]> = [
    ["a block by the caller", (call) => people.block(call.caller, call.callee), both],
    ["a block by the callee", (call) => people.block(call.callee, call.caller), both],
    ["a removal in SQL", (call) => remove(call.friendshipId!), both],
    ["the caller's deletion", (call) => deletion(call.caller), ["callee"]],
    ["the callee's deletion", (call) => deletion(call.callee), ["caller"]],
    ["the caller's suspension", (call) => suspend(call.caller), ["callee"]],
    ["the callee's suspension", (call) => suspend(call.callee), ["caller"]],
  ];
  it.each(ends)("after %s: known at 47 hours, unknown at every door at 49, and a report agrees", async (_name, end, viewers) => {
    const call = await hungUp();
    await end(call);
    for (const side of viewers) {
      const viewer = call[side];
      const other = call[side === "caller" ? "callee" : "caller"];
      const report = async () => (await people.send("POST", "/v1/reports", viewer,
        { targetAccountId: other.accountId, context: "call", category: "harassment", callId: call.id })).statusCode;
      await at47();
      expect(await statuses(viewer, call.id), side).toEqual(known);
      expect(await report(), side).toBe(204);
      await at49();
      expect((await answers(viewer, call.id)).map(wire), side).toEqual([missing, missing, missing]);
      expect(await report(), side).toBe(404);
    }
  });

  it.each(both)("knows the call again, for both, after the %s's suspension is lifted", async (suspended) => {
    const call = await hungUp();
    const other = suspended === "caller" ? call.callee : call.caller;
    await suspend(call[suspended]);
    await at49();
    expect(await statuses(other, call.id)).toEqual(unknown);
    await lift(call[suspended]);
    for (const age of [at47, at49]) {
      await age();
      for (const side of both) expect(await statuses(call[side], call.id), side).toEqual(known);
    }
  });

  it("measures by the stored line, knows a call that ended on it, and knows no ended pair without a line", async () => {
    const call = await hungUp();
    const open = await hungUp();
    const lineAtEnd = (plus: string) => line(`(SELECT removed_at FROM friendships WHERE id = $1) + interval '${plus}'`,
      [call.friendshipId]);
    const expectBoth = async (expected: number[], step: string) => {
      for (const side of both) expect(await statuses(call[side], call.id), `${step}, ${side}`).toEqual(expected);
    };
    await remove(call.friendshipId, "47 hours");
    await expectBoth(known, "47 hours");
    await remove(call.friendshipId, "49 hours");
    await expectBoth(unknown, "49 hours");
    await line("clock_timestamp() - interval '72 hours'");
    await expectBoth(known, "49 hours, the job stood still");
    await lineAtEnd("0");
    await expectBoth(known, "on the line");
    await lineAtEnd("1 microsecond");
    await expectBoth(unknown, "just before the line");
    await suite.pool.query("DELETE FROM erase_line");
    try {
      await expectBoth(unknown, "no line");
      expect(await statuses(open.caller, open.id)).toEqual(known);
    } finally {
      await suite.pool.query("INSERT INTO erase_line (id, line) VALUES (1, clock_timestamp() - interval '48 hours')");
    }
  });

  it("answers an old call exactly as an id that never was, after the same earlier refusals", async () => {
    const call = await hungUp();
    await remove(call.friendshipId, "49 hours");
    const whole = ({ statusCode, body, headers }: Awaited<ReturnType<typeof knock>>) =>
      ({ statusCode, body, headers: Object.entries(headers).filter(([name]) => name !== "date") });
    for (const side of both) {
      for (const door of doors) {
        const old = whole(await knock(door, call[side], call.id));
        expect(old.statusCode, `${door}, ${side}`).toBe(404);
        expect(old, `${door}, ${side}`).toEqual(whole(await knock(door, call[side], newOpaqueId("call"))));
      }
    }
    const url = `/v1/calls/${call.id}`;
    expect((await people.send("GET", url)).statusCode).toBe(401);
    expect((await people.send("POST", `${url}/actions`, call.caller, { callId: newOpaqueId("call"), action: "end" })).statusCode)
      .toBe(400);
    expect((await people.send("POST", `${url}/token`, call.caller, {})).statusCode).toBe(400);
    rate.mockRejectedValueOnce(new HttpError(429, "rate_limited"));
    expect((await knock("token", call.caller, call.id)).statusCode).toBe(429);
  });

  it("changes nothing for a suspended viewer: the gate at the session answers first", async () => {
    const old = await hungUp();
    const open = await hungUp();
    await remove(old.friendshipId, "49 hours");
    await suspend(old.caller);
    await suspend(open.caller);
    for (const door of doors) {
      const never = wire(await knock(door, old.caller, newOpaqueId("call")));
      expect(never, door).toEqual([403, '{"error":"suspended"}']);
      expect(wire(await knock(door, old.caller, old.id)), door).toEqual(never);
      expect(wire(await knock(door, open.caller, open.id)), door).toEqual(never);
    }
  });

  // The session gate hides the viewer's own suspension from the doors, so the rule itself is asked.
  it("does not count the viewer's own suspension", async () => {
    const call = await hungUp();
    await suspend(call.caller);
    await at49();
    const knownTo = async (viewer: Person) => (await suite.pool.query<{ known: boolean }>(
      `SELECT ${callKnownSql("c", "$2")} AS known FROM calls c WHERE c.id = $1`, [call.id, viewer.accountId])).rows[0]!.known;
    expect([await knownTo(call.caller), await knownTo(call.callee)]).toEqual([true, false]);
  });

  it("keeps the calls of an earlier friendship unknown after a new one, whose calls are known", async () => {
    const old = await hungUp();
    await remove(old.friendshipId, "49 hours");
    const request = await people.askFriend(old.caller, old.callee);
    expect((await people.send("POST", `/v1/friend-requests/${request.id}/actions`, old.callee,
      { requestId: request.id, action: "accept" })).statusCode).toBe(200);
    const next = (await suite.pool.query<{ id: string }>(
      "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL",
      orderedPair(old.caller.accountId, old.callee.accountId))).rows[0]!.id;
    const id = newOpaqueId("call");
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1,$2,$3,$4,'ended', now() - interval '2 hours', now() - interval '119 minutes')`,
    [id, next, old.caller.accountId, old.callee.accountId]);
    for (const step of ["the new pair is open", "the new pair has just ended"]) {
      for (const side of both) {
        expect(await statuses(old[side], old.id), `${step}, ${side}`).toEqual(unknown);
        expect(await statuses(old[side], id), `${step}, ${side}`).toEqual(known);
      }
      await remove(next, "1 hour");
    }
  });

  it("answers a practice call of the same two people as before, 49 hours after a block", async () => {
    const friend = await hungUp();
    const { callId } = await seedPracticeCall(suite.pool, friend.caller.accountId, friend.callee.accountId,
      { state: "ended", endedAt: new Date(), endKind: "hangup" });
    expect((await people.block(friend.caller, friend.callee)).statusCode).toBe(204);
    for (const side of both) {
      await at47();
      const before = (await answers(friend[side], callId)).map(wire);
      expect(before.map(([status]) => status), side).toEqual(known);
      await at49();
      expect((await answers(friend[side], callId)).map(wire), side).toEqual(before);
      expect(await statuses(friend[side], friend.id), side).toEqual(unknown);
    }
  });

  const atOnce = async (holder: number, request: ReturnType<typeof knock>) => {
    let settled = false;
    const reply = Promise.resolve(request).finally(() => { settled = true; });
    while (!settled) {
      const waiting = await suite.pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holder]);
      if (waiting.rowCount) return "waited";
      await delay(5);
    }
    return wire(await reply);
  };
  it.each(["accepted", "ended"] as const)("answers 404 at once for an old %s call whose pair key and row are held", async (state) => {
    const call = state === "ended" ? await hungUp() : await people.friendCall(state);
    await remove(call.friendshipId!, "49 hours");
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await lockPairKeys(holder, [call.caller.accountId, call.callee.accountId], "exclusive");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      for (const side of both) {
        for (const door of doors) expect(await atOnce(pid, knock(door, call[side], call.id)), `${door}, ${side}`).toEqual(missing);
      }
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("asks LiveKit nothing and stores no participant for an old call at the token door", async () => {
    const call = await people.friendCall("accepted");
    const participants = async () => (await suite.pool.query(
      "SELECT account_id FROM call_participants WHERE call_id = $1", [call.id])).rows;
    asked = [];
    expect((await knock("token", call.caller, call.id)).statusCode).toBe(200);
    expect(asked).toContain("probe");
    expect(await participants()).toEqual([{ account_id: call.caller.accountId }]);
    await remove(call.friendshipId!, "49 hours");
    asked = [];
    for (const side of both) expect(wire(await knock("token", call[side], call.id)), side).toEqual(missing);
    expect(asked).toEqual([]);
    expect(await participants()).toEqual([{ account_id: call.caller.accountId }]);
  });

  // The look sees the row; it is gone by the time the request has its key or row lock (F-T-052-1001).
  it.each([["action", "ringing"], ["action", "ended"], ["token", "accepted"]] as const)(
    "the %s door answers 404 when the %s call is deleted between the look and the lock", async (door, state) => {
      const call = state === "ended" ? await hungUp() : await people.friendCall(state);
      // F-T-052-1300: the ring's own delivery takes the pair's key too; the wait held below must be the request's.
      if (state === "ringing") await expect.poll(() => sentRings.has(call.id)).toBe(true);
      const reply = await people.whileHeld(async (db: Pick<Pool, "query">) => {
        await lockPairKeys(db as PoolClient, [call.caller.accountId, call.callee.accountId], "exclusive");
        await db.query("DELETE FROM call_participants WHERE call_id = $1", [call.id]);
        await db.query("DELETE FROM calls WHERE id = $1", [call.id]);
      }, () => knock(door, call.caller, call.id));
      expect(wire(reply)).toEqual(missing);
    });

  it("gives 404 and writes nothing for a ring left over from before the line; the sweep still expires it", async () => {
    const call = await people.friendCall("ringing");
    await remove(call.friendshipId!, "49 hours");
    await people.ringOut(suite.pool, call.id);
    const stored = async () => (await suite.pool.query(`SELECT to_jsonb(c) AS call,
      (SELECT count(*) FROM call_participants WHERE call_id = c.id) AS participants,
      (SELECT count(*) FROM room_cleanup WHERE call_id = c.id) AS cleanups,
      (SELECT count(*) FROM room_provisioning WHERE call_id = c.id) AS provisionings
      FROM calls c WHERE c.id = $1`, [call.id])).rows[0];
    const before = await stored();
    asked = [];
    const actions = [["callee", "accept"], ["callee", "decline"], ["caller", "cancel"], ["caller", "end"], ["callee", "end"]] as const;
    for (const [side, name] of actions) expect(wire(await people.action(call[side], call.id, name)), name).toEqual(missing);
    for (const side of both) {
      expect(wire(await knock("read", call[side], call.id)), side).toEqual(missing);
      expect(wire(await knock("token", call[side], call.id)), side).toEqual(missing);
    }
    expect(await stored()).toEqual(before);
    expect(asked).toEqual([]);
    await expireRingingCalls({ pool: suite.pool, config: { ...suite.config, FRIEND_CALLS_ENABLED: true }, media,
      warnRoomCleanup: () => undefined, delivery: new Delivery(undefined), rate: {} as Services["rate"] });
    expect((await stored()).call.state).toBe("expired");
  });
});
