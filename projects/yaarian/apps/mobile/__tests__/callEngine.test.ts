import type { Call, ServerEvent } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { CallEngine, type CallApi } from "../src/calls/callEngine";
import type { CallMedia, RoomHandlers } from "../src/calls/liveKitRoom";
import { EventBus } from "../src/events/bus";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";

/**
 * The call engine is driven directly (no rendering): fake API, fake media, fake clock and timers. Each test
 * is a case the fix-pass-2 review showed failing at e5a1504.
 */

const CALL_B = "call_EEEEEEEEEEEEEEEEEEEEEE";
const T0 = Date.parse("2026-12-16T12:00:10.000Z");
const AFTER_EXPIRY = Date.parse("2026-12-16T12:01:05.000Z");

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

interface FakeMedia extends Omit<CallMedia, "closed"> {
  closed: boolean;
  handlers: RoomHandlers | null;
  captureStopped: boolean;
  join: jest.Mock;
  setMuted: jest.Mock;
  setSpeaker: jest.Mock;
  teardown: jest.Mock;
}

type JoinImpl = (handlers: RoomHandlers) => Promise<"connected" | "stopped">;

function fakeMedia(join?: JoinImpl): FakeMedia {
  const media: FakeMedia = {
    handlers: null,
    captureStopped: false,
    closed: false,
    join: jest.fn(async (_access: unknown, handlers: RoomHandlers) => {
      media.handlers = handlers;
      return join === undefined ? ("connected" as const) : await join(handlers);
    }),
    setMuted: jest.fn(async () => undefined),
    setSpeaker: jest.fn(async () => undefined),
    // Like the real media: closes and stops capture synchronously.
    teardown: jest.fn(() => {
      media.closed = true;
      media.captureStopped = true;
      return Promise.resolve();
    }),
  };
  return media;
}

function setup() {
  const clock = { now: T0 };
  const timers: { callback: () => void; ms: number; cleared: boolean }[] = [];
  const bus = new EventBus();
  const api = {
    startCall: jest.fn<Promise<Call>, [unknown]>(async () => makeCall()),
    actOnCall: jest.fn<Promise<Call>, [{ callId: string; action: string }]>(async ({ callId, action }) =>
      makeCall({ id: callId, state: action === "accept" ? "accepted" : "ended" }),
    ),
    getCall: jest.fn<Promise<Call>, [string]>(async (callId) => makeCall({ id: callId })),
    requestRoomToken: jest.fn(async () => ({ serverUrl: "wss://lk.example.test", token: "aaaa.bbbb.cccc" })),
  };
  const medias: FakeMedia[] = [];
  /** Join behaviours for the next media instances, in order (default: connects at once). */
  const joins: JoinImpl[] = [];
  const engine = new CallEngine({
    api: api as unknown as CallApi,
    me: ME,
    subscribe: (listener) => bus.subscribe(listener),
    createMedia: () => {
      const media = fakeMedia(joins.shift());
      medias.push(media);
      return media;
    },
    now: () => clock.now,
    setTimer: (callback, ms) => {
      const timer = { callback, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
  });
  const disconnect = engine.connect();
  const publish = (event: Record<string, unknown>) =>
    bus.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as unknown as ServerEvent);
  const fireRingTimer = () => {
    const live = timers.filter((timer) => !timer.cleared);
    live[live.length - 1]?.callback();
  };
  return { engine, api, bus, clock, medias, joins, publish, disconnect, fireRingTimer };
}

const incomingCall = (overrides: Partial<Call> = {}) => makeCall({ caller: FRIEND, callee: ME, ...overrides });
const actions = (api: ReturnType<typeof setup>["api"]) => api.actOnCall.mock.calls.map(([input]) => input.action);

/** Starts an outgoing call and has the friend accept it, so media is joined. */
async function activeOutgoing(s: ReturnType<typeof setup>) {
  s.engine.start(FRIENDSHIP as never);
  await flush();
  s.publish({ type: "call.accepted", callId: CALL_ID });
  await flush();
}

describe("incoming calls: the microphone opens only after this client's own accept (item 1)", () => {
  it("call.accepted without a local accept ends as answeredElsewhere and never requests a token", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    expect(s.engine.getState().phase.kind).toBe("incoming");
    s.publish({ type: "call.accepted", callId: CALL_ID });
    await flush();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "answeredElsewhere" });
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    expect(s.medias).toHaveLength(0);
    expect(s.api.actOnCall).not.toHaveBeenCalled(); // never ends the other device's call
  });

  it("a reconcile that finds the call accepted, with no local accept, ends as answeredElsewhere", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.api.getCall.mockResolvedValue(incomingCall({ state: "accepted" }));
    s.engine.socketOpened();
    await flush();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "answeredElsewhere" });
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    expect(s.medias).toHaveLength(0);
  });

  it("call.accepted while our accept is in flight waits for it, then goes active and asks for the token once", async () => {
    const s = setup();
    const accept = deferred<Call>();
    s.api.actOnCall.mockReturnValueOnce(accept.promise);
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.engine.accept();
    s.publish({ type: "call.accepted", callId: CALL_ID });
    expect(s.engine.getState().phase.kind).toBe("incoming");
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    accept.resolve(incomingCall({ state: "accepted" }));
    await flush();
    expect(s.engine.getState().phase.kind).toBe("active");
    expect(s.api.requestRoomToken).toHaveBeenCalledTimes(1);
    expect(s.medias[0]!.join).toHaveBeenCalledTimes(1);
  });

  it("call.accepted while our accept is in flight, then the accept is refused (409): answeredElsewhere, no media", async () => {
    const s = setup();
    const accept = deferred<Call>();
    s.api.actOnCall.mockReturnValueOnce(accept.promise);
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.engine.accept();
    s.publish({ type: "call.accepted", callId: CALL_ID });
    accept.reject(new ApiError("conflict", 409));
    await flush();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "answeredElsewhere" });
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
  });

  it("an ambiguous accept failure whose reconcile finds the call accepted ends as answeredElsewhere", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.api.actOnCall.mockRejectedValueOnce(new ApiError("network", 0));
    s.api.getCall.mockResolvedValue(incomingCall({ state: "accepted" }));
    s.engine.accept();
    await flush();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "answeredElsewhere" });
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    expect(s.medias).toHaveLength(0);
  });

  it("pressing Accept after the call was answered elsewhere sends no accept request", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.publish({ type: "call.accepted", callId: CALL_ID });
    s.engine.accept();
    await flush();
    expect(s.api.actOnCall).not.toHaveBeenCalled();
  });

  it("an incoming call accepted here (own accept answered) goes active, and leaving it sends end", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.engine.accept();
    await flush();
    expect(s.engine.getState().phase.kind).toBe("active");
    s.engine.leave();
    await flush();
    expect(actions(s.api)).toEqual(["accept", "end"]);
    expect(s.medias[0]!.captureStopped).toBe(true);
  });

  it("call.ringing from this account's own other session (caller === me) is never adopted", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: makeCall() });
    s.publish({ type: "call.accepted", callId: CALL_ID });
    await flush();
    expect(s.engine.getState().phase.kind).toBe("idle");
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    expect(s.medias).toHaveLength(0);
  });

  it("leaving while the accept is in flight, then the accept succeeds: the call is ended and media never starts", async () => {
    const s = setup();
    const accept = deferred<Call>();
    s.api.actOnCall.mockReturnValueOnce(accept.promise);
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.engine.accept();
    s.engine.leave();
    accept.resolve(incomingCall({ state: "accepted" }));
    await flush();
    expect(actions(s.api)).toEqual(["accept", "end"]);
    expect(s.api.requestRoomToken).not.toHaveBeenCalled();
    expect(s.medias).toHaveLength(0);
  });
});

describe("block and teardown always stop capture (item 2)", () => {
  it("block() on an active call stops the microphone before returning, and still ends the call", async () => {
    const s = setup();
    await activeOutgoing(s);
    expect(s.medias[0]!.join).toHaveBeenCalled();
    s.engine.block(FRIEND);
    expect(s.medias[0]!.captureStopped).toBe(true); // synchronously, before any request settles
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "blocked" });
    await flush();
    expect(actions(s.api)).toEqual(["end"]);
  });

  it("block() on a ringing outgoing call ends it as blocked and cancels it", async () => {
    const s = setup();
    s.engine.start(FRIENDSHIP as never);
    await flush();
    expect(s.engine.getState().phase.kind).toBe("outgoing");
    s.engine.block(FRIEND);
    await flush();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "blocked" });
    expect(actions(s.api)).toEqual(["cancel"]);
  });

  it("blocking someone who is not on the call changes nothing", async () => {
    const s = setup();
    await activeOutgoing(s);
    s.engine.block("acct_ZZZZZZZZZZZZZZZZZZZZZZ");
    expect(s.engine.getState().phase.kind).toBe("active");
    expect(s.medias[0]!.captureStopped).toBe(false);
  });

  it("block.applied for the peer, without call.ended, tears the call down; for another account it does not", async () => {
    const s = setup();
    await activeOutgoing(s);
    s.publish({ type: "block.applied", accountId: "acct_ZZZZZZZZZZZZZZZZZZZZZZ" });
    expect(s.engine.getState().phase.kind).toBe("active");
    s.publish({ type: "block.applied", accountId: FRIEND });
    expect(s.medias[0]!.captureStopped).toBe(true);
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "blocked" });
  });

  it("a failed block request is reported and the call stays ended", async () => {
    const s = setup();
    await activeOutgoing(s);
    s.engine.block(FRIEND);
    s.engine.blockFailed();
    expect(s.engine.getState().phase.kind).toBe("ended");
    expect(s.engine.getState().error).toMatch(/blocking didn't go through/);
  });

  it("disconnecting the engine (leaving the screen) stops capture and hangs up", async () => {
    const s = setup();
    await activeOutgoing(s);
    s.disconnect();
    expect(s.medias[0]!.captureStopped).toBe(true);
    await flush();
    expect(actions(s.api)).toEqual(["end"]);
  });

  it("a token reply that arrives after teardown never joins, and its media is torn down", async () => {
    const s = setup();
    const token = deferred<{ serverUrl: string; token: string }>();
    s.api.requestRoomToken.mockReturnValueOnce(token.promise);
    await activeOutgoing(s);
    s.engine.leave();
    token.resolve({ serverUrl: "wss://lk.example.test", token: "aaaa.bbbb.cccc" });
    await flush();
    expect(s.medias[0]!.join).not.toHaveBeenCalled();
    expect(s.medias[0]!.teardown).toHaveBeenCalled();
  });

  it("a failed join (no valid audio publication) is shown as failed, never connected, and tears the media down", async () => {
    const s = setup();
    s.joins.push(() => Promise.reject(new Error("no audio publication")));
    await activeOutgoing(s);
    expect(s.engine.getState().active.status).toBe("failed");
    expect(s.engine.getState().active.error).toMatch(/Couldn't connect/);
    expect(s.medias[0]!.teardown).toHaveBeenCalled();
    expect(s.engine.getState().phase.kind).toBe("active"); // the call itself continues until the user ends it
  });
});

describe("ringing that runs out locally is terminal (item 4)", () => {
  it("an outgoing ring whose deadline passes without a server event ends as expired and can be dismissed", async () => {
    const s = setup();
    s.engine.start(FRIENDSHIP as never);
    await flush();
    s.clock.now = AFTER_EXPIRY;
    s.fireRingTimer();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "expired" });
    s.engine.dismiss();
    expect(s.engine.getState().phase.kind).toBe("idle");
  });

  it("an incoming ring whose deadline passes ends as expired and can be dismissed", async () => {
    const s = setup();
    s.publish({ type: "call.ringing", call: incomingCall() });
    s.clock.now = AFTER_EXPIRY;
    s.fireRingTimer();
    expect(s.engine.getState().phase).toMatchObject({ kind: "ended", reason: "expired" });
    s.engine.dismiss();
    expect(s.engine.getState().phase.kind).toBe("idle");
    expect(s.api.actOnCall).not.toHaveBeenCalled();
  });

  it("after local expiry an outgoing call that is still ringing on the server is cancelled, and an accepted one is ended", async () => {
    const ringing = setup();
    ringing.engine.start(FRIENDSHIP as never);
    await flush();
    ringing.clock.now = AFTER_EXPIRY;
    ringing.api.getCall.mockResolvedValue(makeCall({ state: "ringing" }));
    ringing.fireRingTimer();
    await flush();
    expect(actions(ringing.api)).toEqual(["cancel"]);

    const accepted = setup();
    accepted.engine.start(FRIENDSHIP as never);
    await flush();
    accepted.clock.now = AFTER_EXPIRY;
    accepted.api.getCall.mockResolvedValue(makeCall({ state: "accepted" }));
    accepted.fireRingTimer();
    await flush();
    expect(actions(accepted.api)).toEqual(["end"]);
    expect(accepted.medias).toHaveLength(0); // a call that expired here never opens the microphone
  });

  it("pressing leave on an already expired ring sends no cancel", async () => {
    const s = setup();
    s.engine.start(FRIENDSHIP as never);
    await flush();
    s.clock.now = AFTER_EXPIRY;
    s.fireRingTimer();
    s.engine.leave();
    expect(s.api.actOnCall).not.toHaveBeenCalled();
  });
});

describe("async work is bound to its call and media generation (item 5)", () => {
  it("hang-up uses end, not cancel, when the call was already accepted by the time the start reply arrived", async () => {
    const s = setup();
    const start = deferred<Call>();
    s.api.startCall.mockReturnValueOnce(start.promise);
    s.engine.start(FRIENDSHIP as never);
    s.engine.leave(); // the user gives up while POST /v1/calls is in flight
    start.resolve(makeCall({ state: "accepted" }));
    await flush();
    expect(actions(s.api)).toEqual(["end"]);
  });

  it("a join from call A that finishes after call B started never changes B", async () => {
    const s = setup();
    const gateA = deferred<"connected">();
    s.joins.push(() => gateA.promise);
    await activeOutgoing(s); // A's join is held open
    const mediaA = s.medias[0]!;
    s.engine.leave();
    s.engine.dismiss();
    s.api.startCall.mockResolvedValueOnce(makeCall({ id: CALL_B }));
    s.engine.start(FRIENDSHIP as never);
    await flush();
    s.publish({ type: "call.accepted", callId: CALL_B });
    await flush();
    expect(s.medias).toHaveLength(2);
    expect(s.engine.getState().active.status).toBe("connected");
    gateA.resolve("connected");
    await flush();
    expect(s.engine.getState().active.status).toBe("connected");
    expect(mediaA.teardown).toHaveBeenCalled();
    expect(s.medias[1]!.teardown).not.toHaveBeenCalled();
  });

  it("a stale disconnect callback and a stale mute result from call A never touch call B", async () => {
    const s = setup();
    await activeOutgoing(s);
    const mediaA = s.medias[0]!;
    const handlersA = mediaA.handlers!;
    const muteA = deferred<void>();
    mediaA.setMuted.mockReturnValueOnce(muteA.promise);
    s.engine.toggleMute();
    s.engine.leave();
    s.engine.dismiss();
    s.api.startCall.mockResolvedValueOnce(makeCall({ id: CALL_B }));
    s.engine.start(FRIENDSHIP as never);
    await flush();
    s.publish({ type: "call.accepted", callId: CALL_B });
    await flush();
    expect(s.engine.getState().active).toMatchObject({ status: "connected", muted: false });
    s.api.getCall.mockClear();
    handlersA.onDisconnected();
    muteA.resolve();
    await flush();
    expect(s.engine.getState().active).toMatchObject({ status: "connected", muted: false, error: null });
    expect(s.api.getCall).not.toHaveBeenCalled();
  });

  it("mute and speaker are disabled until the room is connected, flip only after success, and survive a failure", async () => {
    const s = setup();
    const gate = deferred<"connected">();
    s.joins.push(() => gate.promise);
    await activeOutgoing(s);
    s.engine.toggleMute();
    s.engine.toggleSpeaker();
    expect(s.medias[0]!.setMuted).not.toHaveBeenCalled();
    expect(s.medias[0]!.setSpeaker).not.toHaveBeenCalled();
    gate.resolve("connected");
    await flush();
    s.medias[0]!.setMuted.mockRejectedValueOnce(new Error("mic busy"));
    s.engine.toggleMute();
    await flush();
    expect(s.engine.getState().active).toMatchObject({ muted: false, controlsBusy: false });
    expect(s.engine.getState().active.error).toMatch(/didn't work/);
    s.engine.toggleMute();
    await flush();
    expect(s.engine.getState().active).toMatchObject({ muted: true, error: null });
    s.engine.toggleSpeaker();
    await flush();
    expect(s.engine.getState().active.speakerOn).toBe(true);
  });

  it("a dropped room is shown as disconnected, never connected, and reconciles with the server", async () => {
    const s = setup();
    await activeOutgoing(s);
    s.api.getCall.mockResolvedValue(makeCall({ state: "accepted" }));
    s.medias[0]!.handlers!.onDisconnected();
    await flush();
    expect(s.engine.getState().active.status).toBe("disconnected");
    expect(s.api.getCall).toHaveBeenCalledWith(CALL_ID);
  });
});
