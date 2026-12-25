// T-041 S5a (design t041-s5-design.md sections 3 and 8, D-345): when one person blocks the other during a call, the other
// person gets what an ordinary end gives. Two fresh pairs take the same steps; one call ends by the ordinary act, one by a
// block. Everything the other person gets is compared as a whole: events and pushes in their order, then GET, each of the four
// actions, a room token and a report.
import type { FriendRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { againOn503, callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Act = (actor: Person, them: Person, call: TestCall) => Promise<unknown>;

// Ids and handles of one pair become their role; event ids and times differ between the two pairs by nature.
function plain(value: unknown, labels: Map<string, string>): unknown {
  if (Array.isArray(value)) return value.map((entry) => plain(entry, labels));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, plain(entry, labels)]));
  }
  if (typeof value !== "string") return value;
  return labels.get(value) ?? (value.startsWith("evt_") ? "<event>" : /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? "<time>" : value);
}

describe.skipIf(skipDbTests)("T-041 S5a twin: a block reads like an ordinary end (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const open: Array<() => unknown> = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 20_000);
  // Each test closes its app: a ring sweep left running would take the next test's ring and send its events elsewhere.
  afterEach(async () => { for (const close of open.splice(0).reverse()) await close(); }, 20_000);
  // The closings make more accounts than the registration limit for everybody allows. Every other limit stays (F-T-041-1462).
  const check = RateLimiter.prototype.check;
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockImplementation(async function (this: RateLimiter, operation, subject) {
    if (operation !== "registerGlobal") await check.call(this, operation, subject);
  });
  afterAll(async () => { limit.mockRestore(); await suite?.close(); }, 20_000);

  // `maintenance` starts the ring sweep: only the ring that runs out by itself needs it.
  async function start(maintenance = false) {
    const pushes: Array<{ account: string; payload: { kind: string } }> = [];
    const push = async (account: string, payload: { kind: string }) => { pushes.push({ account, payload }); };
    const app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, maintenance,
      redisPrefix: suite.redisPrefix, media: idleMedia, push: { standard: push, voip: push as never } });
    const port = await startServer(app, 0);
    open.push(() => app.close());
    return { people: callPeople(app, suite.pool), port, pushes };
  }
  type Started = Awaited<ReturnType<typeof start>>;

  async function record({ people, port, pushes }: Started, setup: () => Promise<TestCall>, byCaller: boolean, act: Act,
    before?: Act) {
    const call = await setup();
    const [actor, them] = byCaller ? [call.caller, call.callee] : [call.callee, call.caller];
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", them.sessionToken]);
    const frames: unknown[] = [];
    socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data))));
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    open.push(() => socket.close());
    // They ask a third person to be friends, who accepts: the event and the push that follow end a stretch. Events and pushes
    // of one account arrive in order.
    const stretch = async () => {
      const marker = await people.person();
      const asked = await people.askFriend(them, marker);
      await people.send("POST", `/v1/friend-requests/${asked.id}/actions`, marker, { requestId: asked.id, action: "accept" });
      const { rows } = await suite.pool.query<{ id: string }>("SELECT id FROM friendships WHERE $1 IN (account_a, account_b) AND $2 IN (account_a, account_b)",
        [them.accountId, marker.accountId]);
      const mine = () => pushes.filter((push) => push.account === them.accountId).map((push) => push.payload as { kind: string; friendshipId?: string });
      const eventEnd = () => frames.findIndex((frame) => JSON.stringify(frame).includes(asked.id));
      const pushEnd = () => mine().findIndex((push) => push.friendshipId === rows[0]!.id);
      await expect.poll(() => Math.min(eventEnd(), pushEnd())).toBeGreaterThanOrEqual(0);
      const got = { events: frames.slice(0, eventEnd()), pushes: mine().slice(0, pushEnd()) };
      frames.length = 0;
      pushes.splice(0, pushes.length, ...pushes.filter((push) => push.account !== them.accountId));
      return got;
    };
    const request = await before?.(actor, them, call) as FriendRequest | undefined;
    await stretch();
    await act(actor, them, call);
    const look = async (name: string, reply: ReturnType<Started["people"]["send"]>) => {
      const { statusCode, headers, body } = await reply;
      // The date and the length differ by nature (the two pairs have handles of different lengths).
      const kept = Object.fromEntries(Object.entries(headers).filter(([key]) => key !== "date" && key !== "content-length"));
      return { name, statusCode, headers: kept, body: body ? JSON.parse(body) as unknown : "" };
    };
    const looks = [await look("GET", people.send("GET", `/v1/calls/${call.id}`, them))];
    for (const name of ["accept", "decline", "cancel", "end"]) looks.push(await look(name, people.action(them, call.id, name)));
    looks.push(await look("token", people.send("POST", `/v1/calls/${call.id}/token`, them)));
    looks.push(await look("report", people.send("POST", "/v1/reports", them,
      { targetAccountId: actor.accountId, context: "call", category: "other", callId: call.id })));
    const labels = new Map([[them.accountId, "<them>"], [actor.accountId, "<actor>"], [them.handle, "<their handle>"],
      [actor.handle, "<actor's handle>"], [call.id, "<call>"], [call.friendshipId ?? "", "<friendship>"], [request?.id ?? "", "<request>"], [call.requestId ?? "", "<talk request>"]]);
    return plain({ ...await stretch(), looks, request }, labels) as
      { events: Array<{ type: string }>; pushes: unknown[]; looks: Array<{ name: string; body: { state?: string } }>; request?: object };
  }

  const succeeds = async (reply: PromiseLike<{ statusCode: number }>) => expect([200, 204]).toContain((await reply).statusCode);
  const blocks = (app: Started): Act => (actor, them) => succeeds(app.people.block(actor, them));
  const does = (app: Started, name: string): Act => (actor, _them, call) => succeeds(app.people.action(actor, call.id, name));

  it.each([
    ["friend ringing, the caller cancels or blocks", "ringing", true, "cancel", "call.cancelled", "cancelled"],
    ["friend ringing, the callee declines or blocks", "ringing", false, "decline", "call.declined", "declined"],
    ["friend call, the caller hangs up or blocks", "accepted", true, "end", "call.ended", "ended"],
    ["friend call, the callee hangs up or blocks", "accepted", false, "end", "call.ended", "ended"],
    ["practice call, the caller hangs up or blocks", "practice", true, "end", "call.ended", "ended"],
    ["practice call, the callee hangs up or blocks", "practice", false, "end", "call.ended", "ended"],
  ] as const)("%s: the other person gets the same", async (_name, kind, byCaller, name, type, state) => {
    const app = await start();
    const setup = () => kind === "practice" ? app.people.practiceCall() : app.people.friendCall(kind);
    const ordinary = await record(app, setup, byCaller, does(app, name));
    expect(ordinary.events.map((event) => event.type)).toEqual([type]);
    expect(ordinary.looks[0]!.body.state).toBe(state);
    expect(await record(app, setup, byCaller, blocks(app))).toStrictEqual(ordinary);
  });

  // S5c3 (design section 6): the closing of an account, by a replacement or by a deletion, is compared the same way. It
  // records the room and closes nothing behind the commit; a hang-up that meets such a record tries the close itself, so it
  // answers as after a block (F-T-052-162). No maintenance pass runs here. The closing is asked again after a slow 503.
  const closes = (app: Started): Act => async (actor) =>
    expect((await againOn503(await app.people.closing(actor))).statusCode).toBe(201);
  const deletes = (app: Started): Act => async (actor) =>
    expect((await againOn503(() => app.people.send("DELETE", "/v1/account", actor))).statusCode).toBe(200);

  it.each([
    ["friend ringing, the caller cancels or closes the account", "ringing", true, "cancel", "call.cancelled"],
    ["friend ringing, the callee declines or closes the account", "ringing", false, "decline", "call.declined"],
    ["friend call, the caller hangs up or closes the account", "accepted", true, "end", "call.ended"],
    ["friend call, the callee hangs up or closes the account", "accepted", false, "end", "call.ended"],
    ["practice call, the caller hangs up or closes the account", "practice", true, "end", "call.ended"],
    ["practice call, the callee hangs up or closes the account", "practice", false, "end", "call.ended"],
  ] as const)("%s: the other person gets the same", async (_name, kind, byCaller, name, type) => {
    const app = await start();
    const setup = () => kind === "practice" ? app.people.practiceCall() : app.people.friendCall(kind);
    const ordinary = await record(app, setup, byCaller, does(app, name));
    expect(ordinary.events.map((event) => event.type)).toEqual([type]);
    expect(await record(app, setup, byCaller, closes(app))).toStrictEqual(ordinary);
    expect(await record(app, setup, byCaller, deletes(app))).toStrictEqual(ordinary);
  });

  // The one wanted difference (design section 3, row 23; D-363): an open friend request between the two ends with the block.
  it.each([["the blocker's", "cancelled", true], ["the other person's", "declined", false]] as const)(
    "practice call with %s open friend request: the block also shows it as %s", async (_whose, status, actorAsked) => {
      const app = await start();
      const ask: Act = (actor, them) => actorAsked ? app.people.askFriend(actor, them) : app.people.askFriend(them, actor);
      const setup = () => app.people.practiceCall();
      const ordinary = await record(app, setup, true, does(app, "end"), ask);
      const updated = { type: "friend.request.updated", request: { ...ordinary.request, status }, v: 1, eventId: "<event>" };
      expect(await record(app, setup, true, blocks(app), ask)).toStrictEqual({ ...ordinary, events: [updated, ...ordinary.events] });
    });

  it.each([["caller", true], ["callee", false]] as const)(
    "a ring that runs out as the %s blocks reads like one that runs out by itself", async (_who, byCaller) => {
      const app = await start(true);
      const setup = () => app.people.friendCall("ringing");
      const state = async (id: string) => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [id])).rows[0]!.state;
      const itself = await record(app, setup, byCaller, async (_actor, _them, call) => {
        await app.people.ringOut(suite.pool, call.id);
        await expect.poll(() => state(call.id), { timeout: 5_000 }).toBe("expired");
      });
      expect(itself.events.map((event) => event.type)).toEqual(["call.expired"]);
      expect(itself.pushes).toEqual(byCaller ? [{ kind: "call.missed", friendshipId: "<friendship>" }] : []);
      // The ring runs out uncommitted and the block is answered before the commit: it sees a ring that is still on and skips
      // its held row (S5c2). The order needs no loop and no timer (F-T-041-1742, 1761); the ring sweep or the loop then ends it.
      const blocked = await record(app, setup, byCaller, async (actor, them, call) => {
        const holder = await suite.pool.connect();
        try {
          await holder.query("BEGIN");
          await app.people.ringOut(holder, call.id);
          await succeeds(app.people.block(actor, them));
          expect(await state(call.id)).toBe("ringing");
          await holder.query("COMMIT");
        } finally {
          await holder.query("ROLLBACK");
          holder.release();
        }
        await expect.poll(() => state(call.id), { timeout: 5_000 }).toBe("expired");
      });
      expect(blocked).toStrictEqual(itself);
    });

  it("lets a hang-up try an untried room record once, and leaves a failed one to the loop", async () => {
    const close = vi.fn(async () => { throw new Error("away"); });
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix,
      media: { ...idleMedia, close } });
    open.push(() => app.close());
    await app.ready();
    const people = callPeople(app, suite.pool);
    const call = await people.friendCall("accepted");
    expect((await people.send("DELETE", "/v1/account", call.caller)).statusCode).toBe(200);
    for (let asked = 0; asked < 2; asked++) {
      expect((await people.action(call.callee, call.id, "end")).statusCode).toBe(503);
      expect(close).toHaveBeenCalledTimes(1);
    }
  });
});
