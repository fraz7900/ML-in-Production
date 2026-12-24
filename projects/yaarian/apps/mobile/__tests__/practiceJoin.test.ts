// T-041 S7 P2b: the call controller joins a practice call. Nothing calls `joinPractice` yet.
import { RoomTokenError, type CallApi, type PracticeCallApi, type PracticeCallView } from "../src/calls/callApi";
import { CallController, PRACTICE_JOIN_LIMIT_MS, TAKE_BACK_WAIT_MS, type PracticeJoin } from "../src/calls/CallController";
import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, blockEvent, elapse, endedEvent, incoming, ringing, settle, validToken } from "../test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "../test-support/fixtures";
import { deferred } from "../test-support/storageFakes";

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];
const REQUEST = { id: REQUEST_ID, requester: FRIEND, recipient: ME };
const view = (call = CALL): PracticeCallView => ({ call, acceptedByThisSession: true });
const notAccepted = () => new RoomTokenError("http", 403, "not_accepted", null);

function world() {
  const log: string[] = [];
  const clock = new FakeClock();
  /** The phone's clock against the one the timers run on. */
  const skew = { ms: 0 };
  const api = new FakeApi(log, { mode: "manual", now: clock.now });
  const media = new FakeMedia(log);
  const reads: ReturnType<typeof deferred<PracticeCallView>>[] = [];
  const ends: ReturnType<typeof deferred<PracticeCallView>>[] = [];
  const later = (into: typeof reads) => {
    const wait = deferred<PracticeCallView>();
    into.push(wait);
    return wait.promise;
  };
  const practiceApi: PracticeCallApi = { accept: () => Promise.reject(new Error("not the controller's")), get: () => later(reads), end: () => later(ends) };
  const controller = new CallController({
    api: api as CallApi, practiceApi, selfId: ME, now: () => clock.now() + skew.ms, setTimer: clock.setTimer, media, acceptEnabled: true,
    blockPeer: () => Promise.reject(new Error("no answer")),
  });
  const over = jest.fn();
  const connected = jest.fn();
  const join = (changes: Partial<PracticeJoin> = {}) =>
    controller.joinPractice({ call: CALL, request: REQUEST, peerName: null, onConnected: connected, onOver: over, ...changes });
  /** The media adapter's part: ask for the token, fail the join with what the provider fails with. */
  const askToken = () => {
    const current = media.joins.at(-1)!;
    void current.token().catch(current.reject);
  };
  const active = async () => {
    join();
    media.joins[0]!.resolve(media.handle(CONNECTED_STATE));
    await settle();
  };
  const phase = () => controller.snapshot().phase;
  return { clock, skew, api, media, controller, reads, ends, over, connected, join, askToken, active, phase };
}

describe("which call is joined", () => {
  it("joins the call of the request, asked or asker, with no ring deadline", () => {
    const asked = world();
    expect(asked.join()).toBe(true);
    expect(asked.controller.snapshot()).toMatchObject({ phase: "joining", role: "callee", peerId: FRIEND, callId: CALL_ID, friendshipId: null, overlay: true, ringExpiresAtMs: null });
    const asker = world();
    expect(asker.join({ call: { ...CALL, caller: ME, callee: FRIEND }, request: { id: REQUEST_ID, requester: ME, recipient: FRIEND } })).toBe(true);
    expect(asker.controller.snapshot()).toMatchObject({ role: "caller", peerId: FRIEND });
  });

  it.each([
    ["another request", { request: { ...REQUEST, id: `treq_${"U".repeat(22)}` } }],
    ["another requester", { request: { ...REQUEST, requester: `acct_${"Z".repeat(22)}` } }],
    ["the two the other way round", { request: { ...REQUEST, requester: ME, recipient: FRIEND } }],
    ["two other people", { call: { ...CALL, callee: `acct_${"Z".repeat(22)}` }, request: { ...REQUEST, recipient: `acct_${"Z".repeat(22)}` } }],
  ])("%s: false, nothing happens", (_name, changes) => {
    const t = world();
    expect(t.join(changes)).toBe(false);
    expect(t.phase()).toBe("idle");
    expect(t.media.joins).toHaveLength(0);
    expect(t.over).not.toHaveBeenCalled();
  });

  it("a call read as ended: false, the word, no slot", () => {
    const t = world();
    expect(t.join({ call: { ...CALL, state: "ended" } })).toBe(false);
    expect(t.over.mock.calls).toEqual([[false]]);
    expect(t.phase()).toBe("idle");
  });
});

describe("the slot is taken", () => {
  it("a friend rings: false, and the ring is neither declined nor touched", () => {
    const t = world();
    t.controller.handleEvent(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    const before = t.controller.snapshot();
    expect(t.join()).toBe(false);
    expect(t.controller.snapshot()).toEqual(before);
    expect(t.api.requests).toHaveLength(0);
  });

  it("an ended call whose screen is up holds it until it is closed", async () => {
    const t = world();
    await t.active();
    t.controller.handleEvent(endedEvent());
    expect(t.join()).toBe(false);
    expect(t.phase()).toBe("ended");
    t.controller.dismiss(t.controller.snapshot().gen);
    expect(t.join()).toBe(true);
  });

  it("a ring that ran out left no screen: the slot is free", () => {
    const t = world();
    t.controller.handleEvent(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    t.clock.advance(60_000);
    expect(t.join()).toBe(true);
  });
});

describe("the room token right after the accept", () => {
  it("503 twice, then the token: joined", async () => {
    const t = world();
    t.join();
    t.askToken();
    for (const wait of [1000, 2000]) {
      t.api.tokenRequests.at(-1)!.reject(new RoomTokenError("http", 503, "internal", null));
      await settle();
      await elapse(t.clock, wait);
    }
    t.api.tokenRequests.at(-1)!.resolve(validToken(t.clock.now()));
    await settle();
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    expect(t.api.tokenRequests).toHaveLength(3);
    expect(t.phase()).toBe("active");
    expect(t.over).not.toHaveBeenCalled();
  });

  it("403: no call screen, the word once, no End", async () => {
    const t = world();
    t.join();
    t.askToken();
    t.api.tokenRequests[0]!.reject(notAccepted());
    await settle();
    expect(t.controller.snapshot()).toMatchObject({ phase: "idle", overlay: false });
    expect(t.over).toHaveBeenCalledTimes(1);
    expect(t.ends).toHaveLength(0);
  });
});

describe("the call ends before this phone joined", () => {
  it("by the event", () => {
    const t = world();
    t.join();
    t.controller.handleEvent(endedEvent());
    expect(t.phase()).toBe("idle");
    expect(t.over).toHaveBeenCalledTimes(1);
    expect(t.media.joins[0]!.signal.aborted).toBe(true);
  });

  it("by a read", async () => {
    const t = world();
    t.join();
    t.controller.refresh();
    t.reads[0]!.resolve(view({ ...CALL, state: "ended" }));
    await settle();
    expect(t.phase()).toBe("idle");
    expect(t.over).toHaveBeenCalledTimes(1);
  });

  it("a read of another request's call is not this call", async () => {
    const t = world();
    t.join();
    t.controller.refresh();
    t.reads[0]!.resolve(view({ ...CALL, requestId: `treq_${"U".repeat(22)}` as never }));
    await settle();
    expect(t.phase()).toBe("idle");
    expect(t.over.mock.calls).toEqual([[false]]);
  });

  it("a block from elsewhere closes it with no screen", () => {
    const t = world();
    t.join();
    t.controller.handleEvent(blockEvent(FRIEND));
    expect(t.phase()).toBe("idle");
    expect(t.over).toHaveBeenCalledWith(true);
  });

  it("a Block on the Connecting screen that the server refuses still sends the one End", async () => {
    const t = world();
    t.join();
    const result = t.controller.blockPeer(FRIEND);
    expect(t.ends).toHaveLength(0); // a block that is accepted ends the call by itself
    await expect(result).resolves.toBe("failed");
    expect([t.ends.length, t.phase()]).toEqual([1, "idle"]);
  });
});

type World = ReturnType<typeof world>;
const down = { ...CONNECTED_STATE, roomConnected: false };
const failToken = async (t: World, status: number) => {
  t.askToken();
  for (const wait of [1000, 2000, 4000, 0]) {
    t.api.tokenRequests.at(-1)!.reject(new RoomTokenError(status === 0 ? "network" : "http", status, "internal", null));
    await settle();
    await elapse(t.clock, wait);
  }
};
const resolveRoom = async (t: World, handle = t.media.handle(CONNECTED_STATE)) => {
  t.media.joins[0]!.resolve(handle);
  await settle();
};

describe("one word for each join that was taken: connected, or over", () => {
  /** How it comes about, the Ends the controller sends, and whether the caller is to stay silent. */
  const ways: [string, (t: World) => unknown, number, boolean][] = [
    ["the token is refused", (t) => (t.askToken(), t.api.tokenRequests[0]!.reject(notAccepted())), 0, false],
    ["503 four times", (t) => failToken(t, 503), 1, false],
    ["no network", (t) => failToken(t, 0), 1, false],
    ["the room cannot be joined", (t) => t.media.joins[0]!.reject(new Error("native")), 1, false],
    ["the room is not connected", (t) => resolveRoom(t, t.media.handle(down)), 1, false],
    ["the microphone cannot be opened", (t) => {
      const handle = t.media.handle(CONNECTED_STATE);
      handle.beginCapture = () => handle.change(down); // the adapter reports a failed capture as a disconnect
      return resolveRoom(t, handle);
    }, 1, false],
    ["the room is lost at the handoff", (t) => {
      const handle = t.media.handle(CONNECTED_STATE);
      t.controller.subscribe((shown) => (shown.phase === "active" ? handle.setSilently(down) : undefined));
      return resolveRoom(t, handle);
    }, 1, false],
    ["the server ends it", (t) => t.controller.handleEvent(endedEvent()), 0, false],
    ["a read says ended", (t) => (t.controller.refresh(), t.reads[0]!.resolve(view({ ...CALL, state: "ended" }))), 0, false],
    ["a read shows another request's call", (t) => (t.controller.refresh(), t.reads[0]!.resolve(view({ ...CALL, requestId: "other" as never }))), 0, false],
    ["End call is tapped", (t) => t.controller.hangUp(t.controller.snapshot().gen, CALL_ID), 1, true],
    ["the join is taken back", (t) => void t.controller.takeBackPractice(CALL_ID), 1, true],
    ["Block is pressed, and refused", (t) => t.controller.blockPeer(FRIEND), 1, true],
    ["a block from elsewhere", (t) => t.controller.handleEvent(blockEvent(FRIEND)), 0, true],
    ["a 401", (t) => t.controller.destroy(), 0, false],
  ];

  it.each(ways)("%s: over, once, and no call screen", async (_name, way, ends, silent) => {
    const t = world();
    t.join();
    await way(t);
    await settle();
    expect(t.over.mock.calls).toEqual([[silent]]);
    expect(t.ends).toHaveLength(ends);
    expect(t.phase()).toBe("idle");
    t.controller.handleEvent(endedEvent());
    t.controller.handleEvent(blockEvent(FRIEND));
    t.controller.destroy();
    expect(t.over).toHaveBeenCalledTimes(1);
    expect(t.connected).not.toHaveBeenCalled();
  });

  it.each([
    ["the server ends it", (t: World) => t.controller.handleEvent(endedEvent())],
    ["sign-out", (t: World) => t.controller.destroy()],
  ])("connected, once, and %s later adds no second word", async (_name, later) => {
    const t = world();
    await t.active();
    expect(t.connected).toHaveBeenCalledTimes(1);
    later(t);
    expect(t.connected).toHaveBeenCalledTimes(1);
    expect(t.over).not.toHaveBeenCalled();
  });

  it("the End is already sent when over is heard", async () => {
    const t = world();
    let sent = -1;
    t.join({ onOver: () => (sent = t.ends.length) });
    await resolveRoom(t, t.media.handle(down));
    expect(sent).toBe(1);
  });

  it("a join that lands after the limit, before its timer ran: not told, the room is left, one End", async () => {
    const t = world();
    t.join();
    t.clock.skip(PRACTICE_JOIN_LIMIT_MS);
    const handle = t.media.handle(CONNECTED_STATE);
    await resolveRoom(t, handle);
    expect(t.over.mock.calls).toEqual([[false]]);
    expect(t.connected).not.toHaveBeenCalled();
    expect([handle.released, t.ends.length, t.phase()]).toEqual([1, 1, "idle"]);
  });

  it("the limit is for the join only: a connected call goes on", async () => {
    const t = world();
    await t.active();
    await elapse(t.clock, PRACTICE_JOIN_LIMIT_MS * 2);
    expect(t.phase()).toBe("active");
    expect(t.over).not.toHaveBeenCalled();
  });

  it("a slot that was not taken says nothing", () => {
    const t = world();
    t.join();
    const over = jest.fn();
    expect(t.join({ onOver: over })).toBe(false);
    t.controller.destroy();
    expect(over).not.toHaveBeenCalled();
  });
});

describe("after joining, as for a friend call", () => {
  it.each([
    ["the server ends it", endedEvent(), "ended"],
    ["a block from elsewhere", blockEvent(FRIEND), "blocked"],
  ])("%s: the ended screen, no word", async (_name, event, endedReason) => {
    const t = world();
    await t.active();
    t.controller.handleEvent(event);
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason, overlay: true });
    expect(t.over).not.toHaveBeenCalled();
  });

  it("a lost connection says so and ends the call through the practice adapter", async () => {
    const t = world();
    t.join();
    const handle = t.media.handle(CONNECTED_STATE);
    t.media.joins[0]!.resolve(handle);
    await settle();
    handle.change({ ...CONNECTED_STATE, roomConnected: false });
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(t.ends).toHaveLength(1);
    expect(t.api.requests).toHaveLength(0);
  });

  it("the session's runtime can join, and a sign-out waits for the practice End", async () => {
    const reply = deferred<unknown>();
    const paths: string[] = [];
    const send = (spec: { path: string }) => {
      paths.push(spec.path);
      return reply.promise;
    };
    const scope = new SessionScope({ api: { send } as never, bus: new EventBus() });
    const clock = new FakeClock();
    const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
    const runtime = callRuntimeFor(scope, { selfId: ME, environment: "test", native, now: clock.now, setTimer: clock.setTimer })!;
    const over = jest.fn();
    expect(runtime.controller.joinPractice({ call: CALL, request: REQUEST, peerName: null, onConnected: jest.fn(), onOver: over })).toBe(true);
    let done = false;
    void runtime.finish().then(() => (done = true));
    await settle();
    expect(over.mock.calls).toEqual([[true]]); // the person signed out: no text
    expect(paths).toContain(`/v1/calls/${CALL_ID}/actions`);
    expect(done).toBe(false);
    reply.resolve({ call: CALL });
    await settle();
    expect(done).toBe(true);
  });

  it("a 503 to End is an end", async () => {
    const t = world();
    await t.active();
    const { gen, callId } = t.controller.snapshot();
    t.controller.hangUp(gen, callId);
    t.ends[0]!.reject(new Error("503"));
    await settle();
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "hangup" });
    expect(t.ends).toHaveLength(1);
  });
});

describe("the limit does not hang on the phone's clock", () => {
  it.each([
    ["1 ms short when the timer fires", -1],
    ["set back an hour during the join", -3_600_000],
    ["set forward an hour before the join", 3_600_000],
  ])("%s: given up after 20 s all the same", async (name, ms) => {
    const t = world();
    if (ms > 0) t.skew.ms = ms;
    t.join();
    if (ms < 0) t.skew.ms = ms;
    await elapse(t.clock, PRACTICE_JOIN_LIMIT_MS - 1);
    expect(t.phase()).toBe("joining");
    await elapse(t.clock, 1);
    expect([t.phase(), t.ends.length]).toEqual(["idle", 1]);
    expect(t.over.mock.calls).toEqual([[false]]);
  });

  it("is counted from the join, not from the time the call was made", async () => {
    const t = world();
    t.join({ call: { ...CALL, createdAt: "2020-01-01T00:00:00.000Z", endsAt: "2020-01-01T00:30:00.000Z" } });
    await elapse(t.clock, PRACTICE_JOIN_LIMIT_MS - 1);
    expect(t.phase()).toBe("joining");
  });
});

describe("taking a join back", () => {
  const settled = (promise: Promise<void>) => {
    const seen = { done: false };
    void promise.then(() => (seen.done = true));
    return seen;
  };

  it.each([
    ["200", (t: World) => t.ends[0]!.resolve(view({ ...CALL, state: "ended" }))],
    ["503", (t: World) => t.ends[0]!.reject(new Error("503"))],
    ["no answer for 10 s", (t: World) => elapse(t.clock, TAKE_BACK_WAIT_MS)],
  ])("settles on %s, not before", async (_name, answer) => {
    const t = world();
    t.join();
    const taken = settled(t.controller.takeBackPractice(CALL_ID));
    expect([t.ends.length, t.phase()]).toEqual([1, "idle"]);
    await elapse(t.clock, TAKE_BACK_WAIT_MS - 1);
    expect(taken.done).toBe(false);
    await answer(t);
    await settle();
    expect(TAKE_BACK_WAIT_MS).toBe(10_000);
    expect(taken.done).toBe(true);
  });

  it("does nothing, and settles at once, with no join, another call, or a connected call", async () => {
    const t = world();
    const none = settled(t.controller.takeBackPractice(CALL_ID));
    t.join();
    const other = settled(t.controller.takeBackPractice("call_BBBBBBBBBBBBBBBBBBBBBB"));
    expect(t.phase()).toBe("joining");
    t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
    await settle();
    const connected = settled(t.controller.takeBackPractice(CALL_ID));
    await settle();
    expect([none.done, other.done, connected.done]).toEqual([true, true, true]);
    expect([t.phase(), t.ends.length]).toEqual(["active", 0]);
  });

  it("leaves the room and stops the join as any end does", () => {
    const t = world();
    t.join();
    void t.controller.takeBackPractice(CALL_ID);
    expect(t.media.joins[0]!.signal.aborted).toBe(true);
  });
});

describe("what a join leaves alone", () => {
  it("a read that says accepted changes nothing, while joining and after", async () => {
    const t = world();
    t.join();
    for (const read of [0, 1]) {
      if (read === 1) {
        t.media.joins[0]!.resolve(t.media.handle(CONNECTED_STATE));
        await settle();
      }
      const before = t.phase();
      t.controller.refresh();
      t.reads[read]!.resolve(view());
      await settle();
      expect(t.phase()).toBe(before);
    }
    expect([t.phase(), t.ends.length]).toEqual(["active", 0]);
  });

  it("after sign-out: false, no word", () => {
    const t = world();
    t.controller.destroy();
    expect(t.join()).toBe(false);
    expect(t.over).not.toHaveBeenCalled();
  });

  it("without the practice adapter: false", () => {
    const clock = new FakeClock();
    const controller = new CallController({
      api: new FakeApi([], { mode: "manual", now: clock.now }) as CallApi, selfId: ME, now: clock.now, setTimer: clock.setTimer,
      media: new FakeMedia([]), acceptEnabled: true, blockPeer: () => Promise.resolve(),
    });
    expect(controller.joinPractice({ call: CALL, request: REQUEST, peerName: null, onConnected: jest.fn(), onOver: jest.fn() })).toBe(false);
    expect(controller.snapshot().phase).toBe("idle");
  });

  it("a ring whose time is over, its timer late, does not hold the slot", () => {
    const t = world();
    t.controller.handleEvent(ringing(incoming(t.clock, { id: "call_BBBBBBBBBBBBBBBBBBBBBB" })));
    t.clock.skip(60_000);
    expect(t.join()).toBe(true);
  });

  it("logs nothing, from the join to its end", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => jest.spyOn(console, level).mockImplementation(() => undefined));
    const t = world();
    t.join({ peerName: "sam" });
    await resolveRoom(t, t.media.handle(down));
    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([]);
    spies.forEach((spy) => spy.mockRestore());
  });
});
