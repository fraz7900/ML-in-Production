import { RoomTokenError } from "../src/calls/callApi";
import { JoinFailure, TOKEN_BACKOFF_MS } from "../src/calls/tokenProvider";
import type { MediaState } from "../src/calls/callTypes";
import {
  CALL_B,
  CALL_ID,
  CONNECTED_STATE,
  FRIEND,
  FRIENDSHIP,
  blockEvent,
  callAt,
  callEvent,
  endedEvent,
  incoming,
  makeHarness,
  ringing,
  ringingOutgoing,
  settle,
  elapse,
  validToken,
  view,
  type FakeHandle,
  type Harness,
} from "../test-support/callFakes";

const DISCONNECTED: MediaState = { ...CONNECTED_STATE, roomConnected: false };
const PENDING_PUBLICATION: MediaState = { roomConnected: true, peerPresent: true, publication: null };
const http = (status: number, code: RoomTokenError["code"] = "internal", retryAfterSeconds: number | null = null) =>
  new RoomTokenError("http", status, code, retryAfterSeconds);

/** Caller to `joining`; the test plays the media adapter, which asks for the credentials when it is ready. */
async function joiningCaller(h: Harness) {
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  await settle();
  return h.media.joins[0]!;
}

/** The adapter's behaviour: ask for the credentials, fail the join with whatever the provider fails with. */
function askForToken(join: Harness["media"]["joins"][number]) {
  const result = join.token().then(
    (token) => ({ ok: true as const, token }),
    (error: unknown) => {
      join.reject(error);
      return { ok: false as const, error };
    },
  );
  return result;
}

async function activeCaller(h: Harness, initial: MediaState = CONNECTED_STATE): Promise<FakeHandle> {
  const join = await joiningCaller(h);
  const handle = h.media.handle(initial);
  join.resolve(handle);
  await settle();
  return handle;
}

describe("joining: token acquisition through the controller", () => {
  it("hands the media adapter a lazy provider: nothing is fetched until it asks", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    expect(h.api.tokenRequests).toHaveLength(0);
    expect(join.token).toEqual(expect.any(Function));
    void askForToken(join);
    await settle();
    expect(h.api.tokenRequests).toHaveLength(1);
    expect(h.api.tokenRequests[0]?.args).toEqual([CALL_ID]);
    const token = validToken(h.clock.now());
    h.api.tokenRequests[0]?.resolve(token);
    await settle();
    await expect(join.token()).resolves.toBe(token);
    expect(h.api.tokenRequests).toHaveLength(1);
  });

  it("starts the ten second budget when the call enters joining", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    h.clock.advance(7000);
    void askForToken(join);
    await settle();
    h.api.tokenRequests[0]?.reject(http(503));
    await settle();
    h.clock.advance(1000);
    await settle();
    expect(h.api.tokenRequests).toHaveLength(2); // 8 s from entry
    h.clock.advance(2000);
    await settle();
    expect(h.api.tokenRequests[1]?.signal?.aborted).toBe(true);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
  });

  it("retries a provisioning 503 and then joins: the call reaches active", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    const asked = askForToken(join);
    await settle();
    h.api.tokenRequests[0]?.reject(http(503));
    await settle();
    h.clock.advance(1000);
    await settle();
    h.api.tokenRequests[1]?.resolve(validToken(h.clock.now()));
    await expect(asked).resolves.toMatchObject({ ok: true });
    join.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", callId: CALL_ID });
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("tears down once with connection_error and one end when the four attempts are exhausted", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    void askForToken(join);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await settle();
      h.api.tokenRequests[attempt]?.reject(http(503));
      await settle();
      h.clock.advance(TOKEN_BACKOFF_MS[attempt] ?? 0);
    }
    await settle();
    expect(h.api.tokenRequests).toHaveLength(4);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(0);
    expect(join.signal.aborted).toBe(true);
  });

  it("ends with the fixed rate-limit notice and one end for a 429 without a usable hint", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    void askForToken(join);
    await settle();
    h.api.tokenRequests[0]?.reject(http(429, "rate_limited", null));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "rate_limited" });
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.api.tokenRequests).toHaveLength(1);
  });

  it("a terminal 4xx tears down with connection_error and does not retry", async () => {
    const h = makeHarness({ manualTokens: true });
    const join = await joiningCaller(h);
    void askForToken(join);
    await settle();
    h.api.tokenRequests[0]?.reject(http(409, "not_accepted"));
    await settle();
    await elapse(h.clock, 20_000);
    await settle();
    expect(h.api.tokenRequests).toHaveLength(1);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
  });

  it("a callee that proved acceptance acquires credentials for the same call", async () => {
    const h = makeHarness({ manualTokens: true });
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    const join = h.media.joins[0]!;
    void askForToken(join);
    await settle();
    expect(h.api.tokenRequests[0]?.args).toEqual([CALL_ID]);
    h.api.tokenRequests[0]?.resolve(validToken(h.clock.now()));
    join.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot().phase).toBe("active");
  });

  describe("teardown while credentials are being acquired", () => {
    it("a terminal event during the retry delay stops the retries; no end, no further token request", async () => {
      const h = makeHarness({ manualTokens: true });
      const join = await joiningCaller(h);
      void askForToken(join);
      await settle();
      h.api.tokenRequests[0]?.reject(http(503));
      await settle();
      h.controller.handleEvent(endedEvent());
      expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "ended" });
      expect(h.clock.pendingTimers()).toBe(0);
      await elapse(h.clock, 20_000);
      await settle();
      expect(h.api.tokenRequests).toHaveLength(1);
      expect(h.api.of("end")).toHaveLength(0);
    });

    it("Close during the request aborts it and a late token is never used", async () => {
      const h = makeHarness({ manualTokens: true });
      const join = await joiningCaller(h);
      const asked = askForToken(join);
      await settle();
      h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
      expect(h.api.tokenRequests[0]?.signal?.aborted).toBe(true);
      h.api.tokenRequests[0]?.resolve(validToken(h.clock.now()));
      await settle();
      const outcome = await asked;
      expect(outcome.ok).toBe(false);
      expect(!outcome.ok && outcome.error instanceof JoinFailure).toBe(false);
      expect(h.media.joins).toHaveLength(1);
      expect(h.controller.snapshot().phase).toBe("ended");
    });

    it("a matching block.applied during the retry delay stops the retries", async () => {
      const h = makeHarness({ manualTokens: true });
      const join = await joiningCaller(h);
      void askForToken(join);
      await settle();
      h.api.tokenRequests[0]?.reject(http(503));
      await settle();
      h.controller.handleEvent(blockEvent(FRIEND));
      await elapse(h.clock, 20_000);
      await settle();
      expect(h.api.tokenRequests).toHaveLength(1);
      expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    });

    it("destroying the session during the retry delay sends no further request", async () => {
      const h = makeHarness({ manualTokens: true });
      const join = await joiningCaller(h);
      void askForToken(join);
      await settle();
      h.api.tokenRequests[0]?.reject(http(503));
      await settle();
      h.controller.destroy();
      await elapse(h.clock, 20_000);
      await settle();
      expect(h.api.tokenRequests).toHaveLength(1);
      expect(h.api.of("end")).toHaveLength(0);
    });

    it("a provider asked for after the session was destroyed makes no request", async () => {
      const h = makeHarness({ manualTokens: true });
      const join = await joiningCaller(h);
      h.controller.destroy();
      await expect(join.token()).rejects.toBeDefined();
      expect(h.api.tokenRequests).toHaveLength(0);
    });
  });
});

describe("active: the connected predicate drives the snapshot", () => {
  it("is connected when the owned audio publication is live, and false while it is joining", async () => {
    const h = makeHarness();
    const join = await joiningCaller(h);
    expect(h.controller.snapshot().connected).toBe(false);
    join.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
  });

  it("begins capture exactly once, after the listener is attached and the room was confirmed connected", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    expect(handle.captureBegins).toBe(1);
    expect(handle.listenersAtCapture).toBe(1);
    handle.change(CONNECTED_STATE);
    expect(handle.captureBegins).toBe(1);
  });

  it("does not begin capture when the handoff finds the room already disconnected", async () => {
    const h = makeHarness();
    const join = await joiningCaller(h);
    const handle = h.media.handle();
    handle.setSilently(DISCONNECTED);
    join.resolve(handle);
    await settle();
    expect(handle.captureBegins).toBe(0);
  });

  it("does not begin capture for a handle that arrives after the call was retired", async () => {
    const h = makeHarness();
    const join = await joiningCaller(h);
    h.controller.handleEvent(endedEvent());
    const handle = h.media.handle();
    join.resolve(handle);
    await settle();
    expect(handle.captureBegins).toBe(0);
  });

  it("is active but not connected while publication is pending, and notifies when it completes", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h, PENDING_PUBLICATION);
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: false });
    const seen: boolean[] = [];
    h.controller.subscribe((snapshot) => seen.push(snapshot.connected));
    handle.change(CONNECTED_STATE);
    expect(seen).toEqual([true]);
    expect(h.controller.snapshot().phase).toBe("active");
  });

  it.each([
    ["the SDK track is muted", { sdkTrackMuted: true }],
    ["the native track is muted", { nativeMuted: true }],
    ["the publication is muted", { publicationMuted: true }],
    ["the track ended", { trackLive: false }],
  ] as const)("goes not-connected, without ending the call, when %s", async (_name, patch) => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    handle.change({ ...CONNECTED_STATE, publication: { ...CONNECTED_STATE.publication!, ...patch } });
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: false });
    handle.change(CONNECTED_STATE);
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
  });

  it("tears down with connection_error and one end when the room disconnects", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    handle.change(DISCONNECTED);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error", connected: false });
    expect(handle.released).toBe(1);
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
    handle.change(DISCONNECTED);
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("a callee that proved ownership also ends the call when the room disconnects", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    const handle = h.media.handle();
    h.media.joins[0]!.resolve(handle);
    await settle();
    handle.change(DISCONNECTED);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("catches a disconnect that happened during the handoff, before any listener existed", async () => {
    const h = makeHarness();
    const join = await joiningCaller(h);
    const handle = h.media.handle();
    handle.setSilently(DISCONNECTED);
    join.resolve(handle);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(handle.released).toBe(1);
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("detaches its listener on teardown", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    expect(handle.listenerCount()).toBe(1);
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(handle.listenerCount()).toBe(0);
  });

  it("a queued callback of call A cannot disconnect call B", async () => {
    const h = makeHarness();
    const handleA = await activeCaller(h);
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { id: CALL_B, state: "accepted" })));
    await settle();
    const handleB = h.media.handle();
    h.media.joins[1]!.resolve(handleB);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", callId: CALL_B, connected: true });
    handleA.change(DISCONNECTED);
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", callId: CALL_B, connected: true });
    expect(handleB.released).toBe(0);
  });

  it("a notification from call A's handle is ignored even when its unsubscribe did nothing", async () => {
    const h = makeHarness();
    const handleA = await activeCaller(h);
    handleA.leakyUnsubscribe = true;
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { id: CALL_B, state: "accepted" })));
    await settle();
    h.media.joins[1]!.resolve(h.media.handle());
    await settle();
    expect(handleA.listenerCount()).toBe(1);
    handleA.change(DISCONNECTED);
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", callId: CALL_B });
  });

  it("a media state read that throws counts as not connected and never throws into the snapshot", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    handle.throwOnState = true;
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: false });
  });

  it("a media state read that throws on a notification retires the call like a disconnect", async () => {
    const h = makeHarness();
    const handle = await activeCaller(h);
    handle.throwOnState = true;
    handle.change(CONNECTED_STATE);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
  });

  it("a stale handoff cannot activate a retired call: the late handle is released and no listener stays", async () => {
    const h = makeHarness();
    const join = await joiningCaller(h);
    h.controller.handleEvent(endedEvent());
    const handle = h.media.handle();
    join.resolve(handle);
    await settle();
    expect(handle.released).toBe(1);
    expect(handle.listenerCount()).toBe(0);
    expect(h.controller.snapshot().phase).toBe("ended");
  });
});
