// T-027 slice 2: DELETE /v1/friendships/:id (tests U1 to U3 and U6 to U8 of tasks/T-027.md).
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { retryRoomCleanup } from "../rooms/media.js";
import { skipDbTests } from "../test-db.js";
import { endedForGoodAtSql } from "./erase/ended.js";
import { unfriendWorld, type UnfriendWorld } from "./test-unfriend.js";

describe.skipIf(skipDbTests)("T-027 removing a friend (requires compose)", { timeout: 60_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
  afterAll(async () => { await w?.close(); }, 20_000);

  const kinds = async (who: Parameters<UnfriendWorld["sent"]>[0], from: number) =>
    w.events.mock.calls.slice(from).filter(([accounts]) => accounts.includes(who.accountId)).map(([, body]) => body);

  it.each(["caller", "callee"] as const)("U1 an accepted call ends as a hang-up, removed by the %s", async (by) => {
    const call = await w.call("accepted");
    const [me, friend] = by === "caller" ? [call.caller, call.callee] : [call.callee, call.caller];
    const from = w.events.mock.calls.length;
    const reply = await w.remove(me, call.friendshipId);
    expect([reply.statusCode, reply.body]).toEqual([204, ""]);
    expect(await w.stored(call.friendshipId)).toEqual({ removed: true, consents: 0 });
    expect(await w.callState(call.id)).toBe("ended");
    expect(await w.cleanups(call.id)).toEqual([]);
    const end = { type: "call.ended", callId: call.id, reason: "hangup" };
    for (const one of [me, friend]) {
      await expect.poll(() => kinds(one, from)).toEqual([expect.objectContaining(end)]);
      const token = await w.people.send("POST", `/v1/calls/${call.id}/token`, one);
      expect([token.statusCode, token.json()]).toEqual([403, { error: "not_accepted" }]);
    }
    const read = await w.people.send("GET", `/v1/calls/${call.id}`, friend);
    expect([read.statusCode, read.json<{ state: string }>().state]).toEqual([200, "ended"]);
    expect((await w.people.action(friend, call.id, "end")).statusCode).toBe(200);
  });

  it.each([["caller", "cancelled"], ["callee", "declined"]] as const)(
    "U2 a ringing call removed by the %s reads as %s", async (by, state) => {
      const call = await w.call("ringing");
      const [me, friend] = by === "caller" ? [call.caller, call.callee] : [call.callee, call.caller];
      const from = w.events.mock.calls.length;
      expect((await w.remove(me, call.friendshipId)).statusCode).toBe(204);
      expect(await w.callState(call.id)).toBe(state);
      for (const one of [me, friend]) {
        await expect.poll(() => kinds(one, from)).toEqual([expect.objectContaining({ type: `call.${state}`, callId: call.id })]);
      }
      const read = await w.people.send("GET", `/v1/calls/${call.id}`, friend);
      expect([read.statusCode, read.json<{ state: string }>().state]).toEqual([200, state]);
      expect((await w.people.action(friend, call.id, by === "caller" ? "decline" : "cancel")).statusCode).toBe(409);
    });

  it("U1 a practice call between the two ends too, and nobody hears of anything else", async () => {
    const { x, y, id } = await w.friends();
    const callId = await w.practice(y, x);
    const from = w.events.mock.calls.length;
    const pushed = w.pushes.map((push) => push.mock.calls.length);
    expect((await w.remove(x, id)).statusCode).toBe(204);
    expect(await w.callState(callId)).toBe("ended");
    for (const one of [x, y]) await expect.poll(() => kinds(one, from)).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 300)); // nothing more comes
    expect(w.events.mock.calls.slice(from).map(([, body]) => body.type)).toEqual(["call.ended", "call.ended"]);
    expect(w.pushes.map((push) => push.mock.calls.length)).toEqual(pushed);
  });

  it("U1 without a call there is no event and no push, and requests to talk and to be friends stay", async () => {
    const { x, y, id } = await w.friends();
    await w.sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at) VALUES ($1,'practice',$2,$3,'en','practice_short','pending',gen_random_uuid(),
      statement_timestamp(), statement_timestamp() + interval '5 minutes')`, [newOpaqueId("treq"), x.accountId, y.accountId]);
    const rows = () => w.sql(`SELECT status FROM talk_requests WHERE requester = $1
      UNION ALL SELECT status FROM friend_requests WHERE sender = $1`, [x.accountId]);
    const before = await rows();
    const from = w.events.mock.calls.length;
    const pushed = w.pushes.map((push) => push.mock.calls.length);
    expect((await w.remove(x, id)).statusCode).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 300)); // nothing comes
    expect(w.events.mock.calls.slice(from)).toEqual([]);
    expect(w.pushes.map((push) => push.mock.calls.length)).toEqual(pushed);
    expect(await rows()).toEqual(before);
  });

  it.each([["the call was written", "AFTER UPDATE ON calls"], ["the clean-up was recorded", "AFTER INSERT ON room_cleanup"]])(
    "U1c one commit: a failure after %s leaves everything", async (_name, event) => {
      const call = await w.call("accepted");
      await w.failing(event, async () => {
        const reply = await w.remove(call.caller, call.friendshipId);
        expect([reply.statusCode, reply.json()]).toEqual([500, { error: "internal" }]);
      });
      expect(await w.stored(call.friendshipId)).toEqual({ removed: false, consents: 2 });
      expect(await w.callState(call.id)).toBe("accepted");
    });

  it("U3 a repeated removal, by either side, answers 204, changes nothing and takes no pair key", async () => {
    const { x, y, id } = await w.friends();
    expect((await w.remove(x, id)).statusCode).toBe(204);
    const at = () => w.sql("SELECT removed_at::text FROM friendships WHERE id = $1", [id]);
    const first = await at();
    const from = w.events.mock.calls.length;
    const holder = await w.suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)",
        [[x.accountId, y.accountId]]);
      for (const by of [x, y]) expect((await w.remove(by, id)).statusCode).toBe(204);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await at()).toEqual(first);
    expect(w.events.mock.calls.slice(from)).toEqual([]);
  }, 8_000);

  it.each(["the remover blocked", "the friend blocked"])("U3 after a block (%s) a removal answers 204", async (who) => {
    const { x, y, id } = await w.friends();
    await (who === "the remover blocked" ? w.people.block(x, y) : w.people.block(y, x));
    expect((await w.remove(x, id)).statusCode).toBe(204);
  });

  it.each(["suspended", "closed"])("U3 a %s friend can be removed: 204, and the friendship is marked ended", async (status) => {
    const { x, y, id } = await w.friends();
    if (status === "closed") expect((await w.people.send("DELETE", "/v1/account", y)).statusCode).toBe(200);
    else await w.sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [y.accountId]);
    expect((await w.stored(id)).removed).toBe(false);
    expect((await w.remove(x, id)).statusCode).toBe(204);
    expect(await w.stored(id)).toEqual({ removed: true, consents: 0 });
  });

  it("U3 unknown or foreign 204, malformed 400, suspended and unsigned callers as on the neighbouring routes", async () => {
    const { caller: x, callee: y, friendshipId: id, id: callId } = await w.call("accepted");
    const stranger = await w.people.person();
    // As for an erased row, which must not tell a deletion from a block (D-643).
    for (const [by, target] of [[x, newOpaqueId("fshp")], [stranger, id]] as const) {
      const reply = await w.remove(by, target);
      expect([reply.statusCode, reply.body]).toEqual([204, ""]);
    }
    expect(await w.stored(id)).toEqual({ removed: false, consents: 2 });
    expect(await w.callState(callId)).toBe("accepted");
    const malformed = await w.remove(x, "not-an-id");
    expect([malformed.statusCode, malformed.json()]).toEqual([400, { error: "invalid_request" }]);
    expect((await w.people.send("DELETE", `/v1/friendships/${id}`)).statusCode).toBe(401);
    await w.sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [y.accountId]);
    const [own, beside] = [await w.remove(y, id), await w.people.send("GET", `/v1/friendships/${id}/messages`, y)];
    expect([own.statusCode, own.json()]).toEqual([403, { error: "suspended" }]);
    expect([beside.statusCode, beside.json()]).toEqual([403, { error: "suspended" }]);
    expect((await w.remove(y, newOpaqueId("fshp"))).statusCode).toBe(403);
    expect(await w.stored(id)).toEqual({ removed: false, consents: 2 });
  });

  it("U3 a body is refused, and nothing is touched", async () => {
    const { caller: x, friendshipId: id, id: callId } = await w.call("accepted");
    const send = (url: string, payload: string, token?: string) => w.app.inject({ method: "DELETE", url, payload,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) } });
    for (const body of [JSON.stringify({ friendshipId: id, extra: 1 }), "{}", "false", "null"]) {
      const reply = await send(`/v1/friendships/${id}`, body, x.sessionToken);
      expect([reply.statusCode, reply.json()], body).toEqual([400, { error: "invalid_request" }]);
    }
    const [own, beside] = [await send(`/v1/friendships/${id}`, "{}"), await send("/v1/session", "{}")];
    expect([own.statusCode, own.body]).toEqual([beside.statusCode, beside.body]);
    expect(await w.stored(id)).toEqual({ removed: false, consents: 2 });
    expect(await w.callState(callId)).toBe("accepted");
    expect((await w.remove(x, id)).statusCode).toBe(204);
  });

  it("U6 the messages stay, chat answers 404 to both, and the chat has ended for good at the removal", async () => {
    const { x, y, id } = await w.friends();
    expect((await w.remove(x, id)).statusCode).toBe(204);
    expect(await w.sql("SELECT 1 FROM messages WHERE friendship_id = $1", [id])).toHaveLength(2);
    for (const by of [x, y]) {
      expect((await w.people.send("GET", `/v1/friendships/${id}/messages`, by)).statusCode).toBe(404);
      expect((await w.people.send("POST", `/v1/friendships/${id}/messages`, by, { friendshipId: id, text: "hi" })).statusCode)
        .toBe(404);
    }
    expect(await w.sql(`SELECT ${endedForGoodAtSql("f")} = f.removed_at AS at_removal FROM friendships f WHERE f.id = $1`, [id]))
      .toEqual([{ at_removal: true }]);
  });

  it("U7 a new request makes a new friendship: not warmed up, no consent, no messages", async () => {
    const { x, y, id } = await w.friends();
    expect((await w.remove(x, id)).statusCode).toBe(204);
    const request = await w.people.askFriend(y, x);
    await w.people.send("POST", `/v1/friend-requests/${request.id}/actions`, x, { requestId: request.id, action: "accept" });
    const { items } = (await w.people.send("GET", "/v1/friendships", x)).json<{ items: { id: string }[] }>();
    const fresh = items[0]!.id;
    expect(fresh).not.toBe(id);
    expect((await w.people.send("GET", `/v1/friendships/${fresh}/messages`, x)).json()).toMatchObject({ items: [] });
    expect(await w.stored(fresh)).toEqual({ removed: false, consents: 0 });
    const consent = await w.people.send("PUT", `/v1/friendships/${fresh}/call-consent`, x, { friendshipId: fresh, enabled: true });
    expect([consent.statusCode, consent.json()]).toEqual([409, { error: "not_warmed_up" }]);
  });

  it("U8 a room that will not close: 204, the call ended, the clean-up stays and warns", async () => {
    const call = await w.call("accepted");
    const close = w.room.close;
    w.room.close = async () => { throw new Error("refused"); };
    let warned = 0;
    const pass = async () => {
      await w.sql("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
      await retryRoomCleanup({ pool: w.suite.pool, config: w.config, media: w.media, warnRoomCleanup: () => { warned++; } });
    };
    try {
      expect((await w.remove(call.caller, call.friendshipId)).statusCode).toBe(204);
      expect(await w.callState(call.id)).toBe("ended");
      expect(await w.cleanups(call.id)).toEqual([{ attempts: 1 }]);
      await pass();
      expect([warned, await w.cleanups(call.id)]).toEqual([1, [{ attempts: 2 }]]);
    } finally {
      w.room.close = close;
    }
    await pass();
    expect(await w.cleanups(call.id)).toEqual([]);
  });

  it("U8 a first try to close that fails itself: 204 and one fixed line without an id", async () => {
    const call = await w.call("accepted");
    const close = w.room.close;
    w.room.close = async () => { throw new Error("refused"); };
    w.lines.length = 0;
    try {
      await w.failing("BEFORE UPDATE ON room_cleanup", async () => {
        expect((await w.remove(call.caller, call.friendshipId)).statusCode).toBe(204);
      });
    } finally {
      w.room.close = close;
    }
    expect(await w.stored(call.friendshipId)).toEqual({ removed: true, consents: 0 });
    expect(await w.cleanups(call.id)).toEqual([{ attempts: 0 }]);
    expect(w.lines.filter((line) => line.includes("unfriend_room_close_failed")))
      .toEqual(['{"error":"unfriend_room_close_failed"}\n']);
    for (const id of [call.id, call.friendshipId, call.caller.accountId, call.callee.accountId]) {
      expect(w.lines.join("")).not.toContain(id);
    }
  });

});
