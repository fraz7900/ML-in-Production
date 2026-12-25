// T-041 S5b (design t041-s5-design.md, section 4 "Token route and accept", tests 4 and 5; D-345): a room token and an
// accept say no more than after an ordinary end. The other person cannot read a block, a staff act or a withdrawn consent
// from the code, the text or the waiting. The reason stands in the log only.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import type { Media } from "./rooms/media.js";
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { capturedLog } from "./test-log-lines.js";
import { roomStub } from "./test-room-media.js";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// A barrier inside LiveKit: `wait` says that it was reached and holds until `release`.
function barrier() {
  let reach!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => { reach = resolve; });
  const released = new Promise<void>((resolve) => { release = resolve; });
  return { reached, release, wait: () => { reach(); return released; } };
}

describe.skipIf(skipDbTests)("T-041 S5b: a token and an accept say no more than an ordinary end (requires compose)",
  { timeout: 40_000 }, () => {
    let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
    let app: ReturnType<typeof buildApp>;
    let people: ReturnType<typeof callPeople>;
    const logged = capturedLog();
    const stub = roomStub();
    let holdClose: (() => Promise<void>) | undefined;
    const media: Media = { ...stub.media,
      close: async (...args) => { await holdClose?.(); await stub.media.close(...args); } };
    const push = async () => undefined;

    beforeAll(async () => {
      suite = await isolatedDatabase();
      app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix,
        media, push: { standard: push, voip: push }, log: logged.log });
      await app.listen({ host: "127.0.0.1", port: 0 });
      people = callPeople(app, suite.pool);
    }, 30_000);
    afterAll(async () => { await app?.close(); await suite?.close(); }, 30_000);

    const token = (by: Person, call: TestCall) => people.send("POST", `/v1/calls/${call.id}/token`, by);
    const sql = (text: string, args: unknown[]) => suite.pool.query(text, args);
    const state = async (call: TestCall) => (await suite.pool.query<{ state: string }>(
      "SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
    const suspend = (who: Person) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [who.accountId]);
    // Everything a reply gives away: all but the date.
    const shown = (reply: Awaited<ReturnType<typeof token>>) => ({ status: reply.statusCode,
      headers: Object.fromEntries(Object.entries(reply.headers).filter(([name]) => name !== "date")),
      body: reply.json() as unknown });

    // A cause that stands while the call still lives, written by SQL; `other` is its source, `me` asks.
    type Cause = (call: TestCall, other: Person, me: Person) => Promise<unknown>;
    const causes: Array<[reason: string, Cause]> = [
      ["blocked", (_call, other, me) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [other.accountId, me.accountId])],
      ["suspended", (_call, other) => suspend(other)],
      ["no_mutual_consent", (call, other) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2",
        [call.friendshipId, other.accountId])],
      ["not_friends", (call) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [call.friendshipId])],
      ["not_adult", (_call, other) => sql("UPDATE accounts SET declared_adult = false WHERE id = $1", [other.accountId])],
      ["not_warmed_up", (call) => sql("UPDATE friendships SET warmed_up_at = NULL, since = clock_timestamp() WHERE id = $1",
        [call.friendshipId])],
    ];

    async function refusedByEveryCause(kind: "ringing" | "accepted", ask: (call: TestCall) => ReturnType<typeof token>) {
      const replies: Array<ReturnType<typeof shown>> = [];
      for (const [reason, cause] of causes) {
        const call = await people.friendCall(kind);
        await cause(call, call.caller, call.callee);
        logged.skip();
        replies.push(shown(await ask(call)));
        expect(await logged.refusals()).toEqual([reason]);
        expect(await state(call)).toBe(kind);
      }
      expect(replies).toEqual(replies.map(() => replies[0]));
      return replies[0];
    }

    it("5: while the call lives, every cause refuses the token with one and the same reply", async () => {
      expect(await refusedByEveryCause("accepted", (call) => token(call.callee, call)))
        .toMatchObject({ status: 403, body: { error: "not_accepted" } });
    });

    // Not `conflict`: the app would read the call again and wait until the ring runs out (F-T-041-995).
    it("5: while it rings, every cause refuses the accept with one and the same reply", async () => {
      expect(await refusedByEveryCause("ringing", (call) => people.action(call.callee, call.id, "accept")))
        .toMatchObject({ status: 409, body: { error: "not_accepted" } });
    });

    const now = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
    it.each([
      ["receiving_off", { receiveCalls: false, quietHours: null }],
      ["quiet_hours", { receiveCalls: true, quietHours: { startUtcMinute: (now + 1380) % 1440, endUtcMinute: (now + 60) % 1440 } }],
    ])("5: the callee's own setting stays named at the accept: %s", async (reason, settings) => {
      const call = await people.friendCall("ringing");
      expect((await people.send("PUT", "/v1/me/call-settings", call.callee, settings)).statusCode).toBe(200);
      const reply = await people.action(call.callee, call.id, "accept");
      expect([reply.statusCode, reply.json()]).toEqual([409, { error: reason }]);
    });

    // F-T-048-243: an account closed or suspended between the sign-in check and the token's own checks. Whose suspension it
    // is decides the word. The sign-in check is followed by the rate check, and the checks under the locks by the probe.
    const moments: Record<string, (between: () => Promise<unknown>, ask: () => ReturnType<typeof token>) => Promise<Awaited<ReturnType<typeof token>>>> = {
      "before the first reading": async (between, ask) => {
        const spy = vi.spyOn(RateLimiter.prototype, "check").mockImplementationOnce(async () => { await between(); });
        try { return await ask(); } finally { spy.mockRestore(); }
      },
      "before the reading under the locks": async (between, ask) => {
        const gate = stub.armProbe();
        const asked = Promise.resolve(ask());
        await gate.entered;
        await between();
        gate.release();
        return asked;
      },
    };
    it.each(Object.keys(moments).flatMap((moment) => [
      [moment, "own", "suspended"], [moment, "the friend's", "not_accepted"]]))(
      "5: %s, %s suspension reads %s", async (moment, whose, word) => {
        const call = await people.friendCall("accepted");
        const suspended = whose === "own" ? call.callee : call.caller;
        logged.skip();
        const reply = await moments[moment]!(() => suspend(suspended), () => token(call.callee, call));
        expect([reply.statusCode, reply.json()]).toEqual([403, { error: word }]);
        expect(await logged.refusals()).toEqual(["suspended"]);
        // The requester's own ended sign-in is 401 from the next request on, as everywhere.
        expect((await token(call.callee, call)).statusCode).toBe(whose === "own" ? 401 : 403);
      });

    // The event types a person gets from now on.
    async function events(of: Person) {
      const { port } = app.server.address() as { port: number };
      const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", of.sessionToken]);
      const types: string[] = [];
      socket.addEventListener("message", (event) => types.push((JSON.parse(String(event.data)) as { type: string }).type));
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      return { types, close: () => socket.close() };
    }

    // The clean-up of the room holds the call row while it waits for LiveKit. A refused token must wait for nothing.
    const ends: Array<[string, (call: TestCall) => PromiseLike<unknown>]> = [
      ["a hang-up", (call) => people.action(call.caller, call.id, "end")],
      ["a block", (call) => people.block(call.caller, call.callee)],
    ];
    it.each(ends)("4: after %s the event arrives and the token answers while the clean-up is still held", async (_what, end) => {
      const call = await people.friendCall("accepted");
      const theirs = await events(call.callee);
      const held = barrier();
      holdClose = held.wait;
      const ending = Promise.resolve(end(call));
      try {
        await held.reached;
        await vi.waitFor(() => expect(theirs.types).toContain("call.ended"), { timeout: 3_000 });
        logged.skip();
        const reply = await Promise.race([Promise.resolve(token(call.callee, call)), sleep(3_000).then(() => "waited" as const)]);
        if (reply === "waited") throw new Error("the token waited for the clean-up");
        expect([reply.statusCode, reply.json()]).toEqual([403, { error: "not_accepted" }]);
        // The early refusal reads nothing about the two, so the log cannot tell the two ends apart either.
        expect(await logged.refusals()).toEqual(["not_accepted"]);
      } finally {
        holdClose = undefined;
        held.release();
        await ending;
        theirs.close();
      }
    });

    // The request found the call live and is in the room probe when the call ends; it then comes to the locks (F-T-041-1143).
    it.each(ends)("4: a token asked before %s answers while the clean-up is still held", async (_what, end) => {
      const call = await people.friendCall("accepted");
      const held = barrier();
      holdClose = held.wait;
      const probe = stub.armProbe();
      const asked = Promise.resolve(token(call.callee, call));
      await probe.entered;
      logged.skip();
      const ending = Promise.resolve(end(call));
      try {
        await held.reached;
        probe.release();
        const reply = await Promise.race([asked, sleep(3_000).then(() => "waited" as const)]);
        if (reply === "waited") throw new Error("the token waited for the clean-up");
        expect([reply.statusCode, reply.json()]).toEqual([403, { error: "not_accepted" }]);
        expect(await logged.refusals()).toEqual(["not_accepted"]);
      } finally {
        holdClose = undefined;
        probe.release();
        held.release();
        await Promise.all([asked, ending]);
      }
    });

    // A ring whose time is over, not yet stored as expired, reads so for everybody, whatever happened to the two since.
    it.each(["nothing", "blocked", "suspended"])("a ring that ran out reads ring_expired, also with: %s", async (reason) => {
      const call = await people.friendCall("ringing");
      await people.ringOut(suite.pool, call.id);
      await causes.find(([name]) => name === reason)?.[1](call, call.caller, call.callee);
      expect(await state(call)).toBe("ringing");
      const reply = await token(call.callee, call);
      expect([reply.statusCode, reply.json()]).toEqual([403, { error: "ring_expired" }]);
      expect(await state(call)).toBe("expired");
      // And the same once it is stored.
      expect((await token(call.callee, call)).json()).toEqual({ error: "ring_expired" });
    });

    it("a block within the ring's time reads not_accepted, also when the token is asked after that time", async () => {
      const call = await people.friendCall("ringing");
      expect((await people.block(call.caller, call.callee)).statusCode).toBe(204);
      await people.ringOut(suite.pool, call.id);
      logged.skip();
      const reply = await token(call.callee, call);
      expect([reply.statusCode, reply.json()]).toEqual([403, { error: "not_accepted" }]);
      expect(await logged.refusals()).toEqual(["not_accepted"]);
    });
  });
