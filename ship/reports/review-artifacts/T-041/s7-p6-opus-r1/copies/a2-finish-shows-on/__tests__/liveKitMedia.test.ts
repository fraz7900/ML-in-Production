import { createAudioQueue, type AudioLease, type AudioQueue } from "../src/calls/audioQueue";
import { NATIVE_CAPTURE_ENABLED } from "../src/calls/captureConfig";
import { isConnected } from "../src/calls/connectedPredicate";
import { createLiveKitMedia, type LiveKitJoin } from "../src/calls/liveKitMedia";
import { SignalingError } from "../src/calls/liveKitSignaling";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakePublication, FakeRoom, FakeTrack, flush, joinRequest, type Log } from "../test-support/mediaFakes";
import { deferred } from "../test-support/storageFakes";

type Outcome = { state: "pending" } | { state: "ok"; handle: LiveKitJoin } | { state: "failed"; error: unknown };

function setup(options: { captureEnabled?: boolean; guardInstalled?: boolean } = {}) {
  const log: Log = [];
  const room = new FakeRoom(log);
  const capture = new FakeCapture(log);
  const bridge = new FakeAudioBridge(log);
  const queue = createAudioQueue(bridge);
  const leases: AudioLease[] = [];
  const transfers: AudioLease[] = [];
  const audio: AudioQueue = {
    ...queue,
    open: (owner) => {
      const lease = queue.open(owner);
      leases.push(lease);
      return lease;
    },
    transfer: (lease, gen) => {
      const next = queue.transfer(lease, gen);
      if (next !== null) transfers.push(next);
      return next;
    },
  };
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "production",
    createRoom: () => room,
    audio,
    capture,
    captureEnabled: options.captureEnabled ?? true,
    guard: { isInstalled: () => options.guardInstalled ?? true, protect: () => log.push("guard:protect") },
    sdk: { setLogLevel: (level) => log.push(`sdk:log:${level}`) },
    now: () => START_MS,
  });
  const abort = new AbortController();
  const outcome: { current: Outcome } = { current: { state: "pending" } };
  const join = (overrides: Parameters<typeof joinRequest>[0] = {}): void => {
    media.join(joinRequest({ signal: abort.signal, ...overrides }, log)).then(
      (handle) => {
        outcome.current = { state: "ok", handle };
      },
      (error: unknown) => {
        outcome.current = { state: "failed", error };
      },
    );
  };
  const handle = (): LiveKitJoin => {
    if (outcome.current.state !== "ok") throw new Error(`join is ${outcome.current.state}`);
    return outcome.current.handle;
  };
  return { log, room, capture, bridge, audio, leases, transfers, abort, outcome, join, handle };
}

async function joined(options: Parameters<typeof setup>[0] = {}) {
  const t = setup(options);
  t.join();
  await flush();
  const handle = t.handle();
  return { ...t, handle };
}

describe("room adapter: the join sequence", () => {
  test("prepares audio with earpiece priority, then asks for credentials, silences the SDK, protects the token and connects", async () => {
    const t = setup();
    t.join();
    await flush();
    expect(t.log).toEqual(["audio:start:true", "token", "sdk:log:silent", "guard:protect", "room:connect"]);
    expect(t.room.connectCalls[0]).toMatchObject({ url: "wss://rtc.example.test", token: "jwt-fake", options: { maxRetries: 0 } });
    expect(t.outcome.current.state).toBe("ok");
  });

  test("the join resolves with a connected room and, before capture starts, no publication", async () => {
    const t = await joined();
    expect(t.handle.state()).toEqual({ roomConnected: true, peerPresent: false, publication: null });
    expect(t.capture.permissionRequests).toBe(0);
  });

  test("an audio start that fails rejects the join before any credential request or connect", async () => {
    const t = setup();
    t.bridge.failStart = true;
    t.join();
    await flush();
    expect(t.outcome.current.state).toBe("failed");
    expect(t.log).toEqual(["audio:start:true", "audio:stop"]); // an unconfirmed start is stopped, never assumed quiet
  });

  test("a credential failure rejects with that error, stops audio and never connects", async () => {
    const t = setup();
    const boom = new Error("token");
    t.join({ token: () => Promise.reject(boom) });
    await flush();
    expect(t.outcome.current).toEqual({ state: "failed", error: boom });
    expect(t.room.connectCalls).toHaveLength(0);
    expect(t.log).toEqual(["audio:start:true", "audio:stop"]);
  });

  test("a signaling failure rejects with its fixed code, disconnects the room and stops audio", async () => {
    const t = setup({ guardInstalled: false });
    t.join();
    await flush();
    const outcome = t.outcome.current;
    expect(outcome.state === "failed" && outcome.error instanceof SignalingError && outcome.error.code).toBe("guard_unavailable");
    expect(t.room.connectCalls).toHaveLength(0);
    expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
    expect(t.room.disconnects).toBe(1);
  });

  test("a room that reports disconnected while connect settles rejects the join", async () => {
    const t = setup();
    t.room.holdConnect = true;
    t.join();
    await flush();
    t.room.emitDisconnected();
    t.room.pendingConnect?.resolve();
    await flush();
    expect(t.outcome.current.state).toBe("failed");
    expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
  });

  test("a slot that is already aborted never starts audio, asks for credentials or connects", async () => {
    const t = setup();
    t.abort.abort();
    t.join();
    await flush();
    expect(t.outcome.current.state).toBe("failed");
    expect(t.log).toEqual([]);
    expect(t.room.connectCalls).toHaveLength(0);
  });

  describe("abort at every stage releases whatever was gained and never reaches the next stage", () => {
    test("during audio start", async () => {
      const t = setup();
      const hold = deferred<void>();
      t.bridge.start = async (config) => {
        t.log.push("audio:start:" + config.earpieceFirst);
        await hold.promise;
        return { applied: true, sessionActive: true, route: "default" };
      };
      t.join();
      await flush();
      t.abort.abort();
      hold.resolve();
      await flush();
      expect(t.outcome.current.state).toBe("failed");
      expect(t.log).toEqual(["audio:start:true", "audio:stop"]);
    });

    test("during the credential request", async () => {
      const t = setup();
      const gate = deferred<ReturnType<typeof joinRequest>["token"] extends () => Promise<infer T> ? T : never>();
      t.join({ token: () => gate.promise });
      await flush();
      t.abort.abort();
      await flush();
      expect(t.room.connectCalls).toHaveLength(0);
      expect(t.outcome.current.state).toBe("failed");
      expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
    });

    test("during connect: the room is disconnected, audio stopped, no capture", async () => {
      const t = setup();
      t.room.holdConnect = true;
      t.join();
      await flush();
      t.abort.abort();
      t.room.pendingConnect?.resolve();
      await flush();
      expect(t.outcome.current.state).toBe("failed");
      expect(t.room.disconnects).toBeGreaterThan(0);
      expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
      expect(t.capture.permissionRequests).toBe(0);
    });
  });
});

describe("room adapter: native capture flag (D-004 follow-up)", () => {
  test("with capture disabled, beginCapture does nothing: no permission, no acquisition, no publication", async () => {
    const t = await joined({ captureEnabled: false });
    t.handle.beginCapture();
    await flush();
    expect(t.capture.permissionRequests).toBe(0);
    expect(t.capture.acquires).toHaveLength(0);
    expect(t.room.pendingPublish).toHaveLength(0);
    expect(isConnected(t.handle.state())).toBe(false);
    expect(t.handle.state().roomConnected).toBe(true);
  });

  test("the shipped default keeps native capture OFF until the device measurement exists", async () => {
    expect(NATIVE_CAPTURE_ENABLED).toBe(false);
  });
});

describe("room adapter: capture sequence (flag on)", () => {
  test("asks permission, then acquires one track for the lease, then publishes that exact track", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    expect(t.log.slice(-3)).toEqual(["capture:permission", "capture:acquire", "room:publish:t1"]);
    expect(t.capture.acquires).toHaveLength(1);
    expect(t.room.publications[0]?.track).toBe(t.capture.tracks[0]);
    expect(isConnected(t.handle.state())).toBe(true);
  });

  test("beginCapture after release starts nothing", async () => {
    const t = await joined();
    t.handle.release();
    t.handle.beginCapture();
    await flush();
    expect(t.capture.permissionRequests).toBe(0);
  });

  test("acquisition is fenced to this call's lease and cancelled through the abort signal on release", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    // F-T-015-708: acquisition is fenced to the ACTIVE generation's lease, never the retired joining lease
    expect(t.capture.acquires[0]?.leaseId).not.toBe(t.leases[0]?.id);
    expect(t.audio.isCurrent(t.leases[0] as AudioLease)).toBe(false);
    // F-T-015-722: pin the exact identity: the id that transfer returned, which is the one lease that is current
    expect(t.transfers).toHaveLength(1);
    expect(t.capture.acquires[0]?.leaseId).toBe(t.transfers[0]?.id);
    expect(t.audio.isCurrent(t.transfers[0] as AudioLease)).toBe(true);
    expect(t.capture.acquires[0]?.signal.aborted).toBe(false);
    t.handle.release();
    expect(t.capture.acquires[0]?.signal.aborted).toBe(true);
  });

  test("the publication completing is itself a state change subscribers are told about", async () => {
    const t = await joined();
    const seen: boolean[] = [];
    t.handle.subscribe(() => seen.push(isConnected(t.handle.state())));
    t.handle.beginCapture();
    await flush();
    expect(seen).toEqual([true]);
  });

  test("beginCapture twice starts one sequence", async () => {
    const t = await joined();
    t.handle.beginCapture();
    t.handle.beginCapture();
    await flush();
    expect(t.capture.permissionRequests).toBe(1);
    expect(t.capture.acquires).toHaveLength(1);
  });

  test("a denied permission tears the call down: the state reads disconnected, subscribers are told, nothing is acquired", async () => {
    const t = await joined();
    t.capture.permission = "denied";
    let notified = 0;
    t.handle.subscribe(() => (notified += 1));
    t.handle.beginCapture();
    await flush();
    expect(t.handle.state().roomConnected).toBe(false);
    expect(notified).toBeGreaterThan(0);
    expect(t.capture.acquires).toHaveLength(0);
  });

  test("a late permission grant after release makes no native acquisition call", async () => {
    const t = await joined();
    t.capture.holdPermission = true;
    t.handle.beginCapture();
    await flush();
    t.handle.release();
    t.capture.pendingPermission?.resolve("granted");
    await flush();
    expect(t.capture.acquires).toHaveLength(0);
  });

  test("a track that arrives after release is stopped and never published", async () => {
    const t = await joined();
    t.capture.holdAcquire = true;
    t.handle.beginCapture();
    await flush();
    t.handle.release();
    t.capture.pendingAcquire?.resolve(t.capture.tracks[0] ?? null);
    await flush();
    expect(t.capture.tracks[0]?.stops).toBeGreaterThanOrEqual(1);
    expect(t.room.pendingPublish).toHaveLength(0);
    expect(t.log.some((line) => line.startsWith("room:publish"))).toBe(false);
  });

  test("a null track (the adapter refused) ends capture without publishing and without crashing", async () => {
    const t = await joined();
    t.capture.holdAcquire = true;
    t.handle.beginCapture();
    await flush();
    t.capture.pendingAcquire?.resolve(null);
    await flush();
    expect(t.room.publications).toHaveLength(0);
    expect(t.handle.state().roomConnected).toBe(false);
  });

  test("the track is registered before the asynchronous publish: release stops it synchronously mid-publish", async () => {
    const t = await joined();
    t.room.holdPublish = true;
    t.handle.beginCapture();
    await flush();
    expect(t.room.pendingPublish).toHaveLength(1);
    t.handle.release();
    expect(t.capture.tracks[0]?.stops).toBe(1);
  });

  test("a publication that completes after release is unpublished by identity and its track stopped again", async () => {
    const t = await joined();
    t.room.holdPublish = true;
    t.handle.beginCapture();
    await flush();
    t.handle.release();
    const publication = t.room.completePublish();
    await flush();
    expect(t.room.unpublished).toContain(publication);
    expect(t.capture.tracks[0]?.stops).toBeGreaterThanOrEqual(2);
  });

  test("a disconnect while publishing leaves no publication behind", async () => {
    const t = await joined();
    t.room.holdPublish = true;
    t.handle.beginCapture();
    await flush();
    t.room.emitDisconnected();
    const publication = t.room.completePublish();
    await flush();
    expect(t.room.unpublished).toContain(publication);
    expect(t.handle.state().roomConnected).toBe(false);
  });

  test("a rejected publish ends capture as a disconnect", async () => {
    const t = await joined();
    t.room.holdPublish = true;
    t.handle.beginCapture();
    await flush();
    t.room.pendingPublish[0]?.reject(new Error("sdk"));
    await flush();
    expect(t.handle.state().roomConnected).toBe(false);
    expect(t.capture.tracks[0]?.stops).toBeGreaterThanOrEqual(1);
  });
});

describe("room adapter: state mirrors the room and the owned publication", () => {
  async function publishing() {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    const publication = t.room.publications[0] as FakePublication;
    const notifications = { count: 0 };
    t.handle.subscribe(() => (notifications.count += 1));
    return { ...t, publication, notifications };
  }

  test("an SDK track mute, a publication mute, a native mute and a track end each flip connected and notify", async () => {
    const t = await publishing();
    t.publication.sdkTrackMuted = true;
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(false);
    t.publication.sdkTrackMuted = false;
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(true);
    t.publication.muted = true;
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(false);
    t.publication.muted = false;
    t.publication.change();
    const track = t.capture.tracks[0]!;
    track.nativeMuted = true;
    track.change();
    expect(isConnected(t.handle.state())).toBe(false);
    track.nativeMuted = false;
    track.live = false;
    track.change();
    expect(isConnected(t.handle.state())).toBe(false);
    expect(t.notifications.count).toBe(6);
  });

  test("a publication of another kind or another track is not owned and does not count", async () => {
    const t = await publishing();
    t.publication.kind = "video";
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(false);
    t.publication.kind = "audio";
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(true);
  });

  test("a publication that is not the owned track does not count and cannot be muted", async () => {
    const t = await publishing();
    (t.publication as { track: unknown }).track = new FakeTrack("other", t.log);
    t.publication.change();
    expect(isConnected(t.handle.state())).toBe(false);
    await t.handle.setMuted(true);
    expect(t.publication.muteCalls).toEqual([]);
  });

  test("a room the SDK reports as not connected is not connected even without a disconnect event", async () => {
    const t = await publishing();
    t.room.connected = false;
    expect(t.handle.state().roomConnected).toBe(false);
  });

  test("a remote disconnect flips roomConnected and notifies once", async () => {
    const t = await publishing();
    t.room.emitDisconnected();
    expect(t.handle.state().roomConnected).toBe(false);
    expect(t.notifications.count).toBe(1);
  });

  test("an unsubscribed listener is not called", async () => {
    const t = await joined();
    let calls = 0;
    const off = t.handle.subscribe(() => (calls += 1));
    off();
    t.room.emitDisconnected();
    expect(calls).toBe(0);
  });
});

describe("room adapter: release", () => {
  test("stops local tracks BEFORE starting the disconnect, then closes the lease and stops audio", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    t.log.length = 0;
    t.handle.release();
    await flush();
    expect(t.log).toEqual(["track:stop:t1", "room:disconnect", "room:unpublish:t1", "audio:stop"]);
  });

  test("a disconnect that throws or rejects triggers the second, fallback stop of the tracks and never throws out", async () => {
    for (const behaviour of ["throw", "reject"] as const) {
      const t = await joined();
      t.handle.beginCapture();
      await flush();
      t.room.disconnectBehaviour = behaviour;
      expect(() => t.handle.release()).not.toThrow();
      await flush();
      expect(t.capture.tracks[0]?.stops).toBe(2);
    }
  });

  test("closes its audio lease synchronously", async () => {
    const t = await joined();
    expect(t.audio.isCurrent(t.leases[0] as AudioLease)).toBe(true);
    t.handle.release();
    expect(t.audio.isCurrent(t.leases[0] as AudioLease)).toBe(false);
  });

  test("is idempotent", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    t.handle.release();
    t.handle.release();
    await flush();
    expect(t.room.disconnects).toBe(1);
    expect(t.log.filter((line) => line === "audio:stop")).toHaveLength(1);
  });

  test("silences its listeners: no notification after release", async () => {
    const t = await joined();
    let calls = 0;
    t.handle.subscribe(() => (calls += 1));
    t.handle.release();
    t.room.emitDisconnected();
    expect(calls).toBe(0);
    expect(t.handle.state().roomConnected).toBe(false);
  });

  test("a release before the audio stop could be acknowledged still lets the next call wait for it", async () => {
    const t = await joined();
    t.bridge.holdStop = true;
    t.handle.release();
    await flush();
    const lease2 = t.audio.open({ sessionId: "S1", callId: "call_B", gen: 4 });
    void t.audio.start(lease2);
    await flush();
    expect(t.log.filter((line) => line.startsWith("audio:start"))).toHaveLength(1);
    t.bridge.held[0]?.resolve({ applied: true, sessionActive: false, route: "default" });
    await flush();
    expect(t.log.filter((line) => line.startsWith("audio:start"))).toHaveLength(2);
  });
});

describe("room adapter: mute and route", () => {
  test("setMuted targets the owned publication and never acquires a new track", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    await t.handle.setMuted(true);
    expect(t.room.publications[0]?.muteCalls).toEqual([true]);
    expect(t.capture.acquires).toHaveLength(1);
  });

  test("calls are serialized: the second waits for the first", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    const pub = t.room.publications[0] as FakePublication;
    const gate = deferred<void>();
    const original = pub.setMuted;
    const started: boolean[] = [];
    pub.setMuted = async (muted) => {
      started.push(muted);
      await gate.promise;
      await original(muted);
    };
    void t.handle.setMuted(true);
    void t.handle.setMuted(false);
    await flush();
    expect(started).toEqual([true]);
    gate.resolve();
    await flush();
    expect(started).toEqual([true, false]);
    expect(pub.muteCalls).toEqual([true, false]);
  });

  test("a mute requested before the publication exists is applied once it does", async () => {
    const t = await joined();
    t.room.holdPublish = true;
    t.handle.beginCapture();
    await flush();
    await t.handle.setMuted(true);
    const publication = t.room.completePublish();
    await flush();
    expect(publication.muteCalls).toEqual([true]);
  });

  test("after release setMuted and setSpeaker do nothing", async () => {
    const t = await joined();
    t.handle.beginCapture();
    await flush();
    t.handle.release();
    await flush();
    t.log.length = 0;
    await t.handle.setMuted(true);
    await t.handle.setSpeaker(true);
    expect(t.log).toEqual([]);
    expect(t.room.publications[0]?.muteCalls).toEqual([]);
  });

  test("setSpeaker goes through the audio queue with the call's own lease", async () => {
    const t = await joined();
    t.log.length = 0;
    await t.handle.setSpeaker(true);
    await t.handle.setSpeaker(false);
    expect(t.log).toEqual(["audio:route:speaker", "audio:route:default"]);
  });
});
