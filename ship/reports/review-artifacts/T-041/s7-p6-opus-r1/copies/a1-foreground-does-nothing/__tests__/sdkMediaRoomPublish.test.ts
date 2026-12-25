/**
 * @jest-environment node
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { isConnected } from "../src/calls/connectedPredicate";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import type { CaptureBridge, CaptureTrack } from "../src/calls/mediaTypes";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../test-support/mediaFakes";
import { loadSdk, type EngineStep, type HarnessPublication, type HarnessTrack, type SdkHarness } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
let nextTrack = 0;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

const never = (): Promise<never> => new Promise<never>(() => undefined);

function setup() {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack(`mst${(nextTrack += 1)}`);
  return { h, wrapper, track };
}

const sdkPublications = (h: SdkHarness): HarnessPublication[] => [...h.room.localParticipant.trackPublications.values()];

async function published() {
  const t = setup();
  const publication = await t.wrapper.publishAudio(t.track);
  const changes = { count: 0 };
  const off = publication.onChange(() => (changes.count += 1));
  return { ...t, publication, changes, off, sdkPublication: sdkPublications(t.h)[0] as HarnessPublication };
}

/** The shipped room adapter over the real wrapper and SDK: `release` is the revoke the call controller performs. */
async function joinedChain() {
  const t = setup();
  const capture: CaptureBridge = { requestPermission: () => Promise.resolve("granted"), acquire: () => Promise.resolve(t.track) };
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "test",
    createRoom: () => t.wrapper,
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture,
    captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  const join = await media.join(joinRequest());
  return { ...t, join };
}

/** The rule: the track is stopped before the disconnect, the connection is closed, and nothing is left published. */
function expectShutDown(h: SdkHarness, track: HarnessTrack): void {
  expect(track.raw.readyState).toBe("ended");
  const released = h.native.calls.indexOf(`release:${track.id}`);
  expect(released).toBeGreaterThanOrEqual(0);
  expect(h.native.calls.slice(released)).not.toContain(`enabled:${track.id}:true`);
  expect(h.log).toContain(`track:stop:${track.id}`);
  expect(h.log.indexOf(`track:stop:${track.id}`)).toBeLessThan(h.log.indexOf("room:disconnect"));
  expect(h.closed()).toBe(true);
  expect(sdkPublications(h)).toHaveLength(0);
}

describe("publishing the owned track", () => {
  test("publishes the raw track itself as the microphone, user-provided, and reports it by identity", async () => {
    const t = await published();
    expect(t.sdkPublication.source).toBe(sdk.lk.Track.Source.Microphone);
    expect(t.sdkPublication.track.isUserProvided).toBe(true);
    expect(t.sdkPublication.track.mediaStreamTrack).toBe(t.track.raw);
    expect(t.publication.track).toBe(t.track);
    expect([t.publication.kind, t.publication.muted, t.publication.sdkTrackMuted]).toEqual(["audio", false, false]);
  });

  test("the call adapter sees a connected audio publication", async () => {
    const t = await joinedChain();
    t.join.beginCapture();
    await settle();
    expect(isConnected(t.join.state())).toBe(true);
    t.join.release();
    await settle();
    expectShutDown(t.h, t.track);
  });

  test("refuses anything but a live raw audio track in a connected room, stops it and never enters the SDK", async () => {
    const refused: ((t: ReturnType<typeof setup>) => CaptureTrack)[] = [
      (t) => ({ ...t.track, mediaStreamTrack: undefined }) as unknown as CaptureTrack,
      (t) => ({ ...t.track, mediaStreamTrack: { kind: "video", readyState: "live" } }) as unknown as CaptureTrack,
      (t) => ({ ...t.track, mediaStreamTrack: { kind: "audio", readyState: "ended" } }) as unknown as CaptureTrack,
      (t) => (t.h.room.setAndEmitConnectionState("signalReconnecting"), t.track),
      (t) => (void t.wrapper.disconnect(), t.track),
    ];
    for (const make of refused) {
      const t = setup();
      await expect(t.wrapper.publishAudio(make(t))).rejects.toThrow("capture_unavailable");
      expect(t.h.log).toContain(`track:stop:${t.track.id}`);
      expect(t.h.reached("createSender")).toBe(0);
    }
  });
});

describe("a revoke during publish always ends with the track stopped and the connection closed", () => {
  const STEPS: EngineStep[] = ["createSender", "addTrack", "negotiate"];
  const OUTCOMES = ["answers late", "rejects late", "never answers"] as const;

  test.each(STEPS.flatMap((step) => OUTCOMES.map((outcome) => [step, outcome] as const)))("revoked while %s is pending, which then %s", async (step, outcome) => {
    const t = await joinedChain();
    const gate = t.h.hold(step);
    t.join.beginCapture();
    await settle();
    expect(t.h.reached(step)).toBe(1);
    expect(t.h.closed()).toBe(false);

    t.join.release();
    await settle();
    expectShutDown(t.h, t.track);

    if (outcome === "answers late") gate.resolve();
    if (outcome === "rejects late") gate.reject(new Error("late"));
    await settle();
    expectShutDown(t.h, t.track);
  });

  test("revoked before the SDK has even wrapped the raw track", async () => {
    const t = await joinedChain();
    const participant = t.h.room.localParticipant;
    const publishTrack = participant.publishTrack.bind(participant);
    let wrappedAtRevoke: number | null = null;
    participant.publishTrack = (...args: Parameters<typeof publishTrack>) => {
      const pending = publishTrack(...args);
      wrappedAtRevoke = t.h.reached("createSender");
      t.join.release();
      return pending;
    };
    t.join.beginCapture();
    await settle();
    expect(wrappedAtRevoke).toBe(0);
    expectShutDown(t.h, t.track);
  });

  test("a publish that rejects without a revoke stops the track, closes the connection and fails the call", async () => {
    const t = await joinedChain();
    const gate = t.h.hold("addTrack");
    t.join.beginCapture();
    await settle();
    gate.reject(new Error("server said no"));
    await settle();
    expectShutDown(t.h, t.track);
    expect(t.join.state().roomConnected).toBe(false);
  });

  test("a publication that comes back without its track is refused, stopped and disconnected", async () => {
    const t = setup();
    t.h.room.localParticipant.publishTrack = async () => ({ track: undefined });
    await expect(t.wrapper.publishAudio(t.track)).rejects.toThrow("publish_revoked");
    await settle();
    expectShutDown(t.h, t.track);
  });

  test("the SDK's own error never leaves the wrapper", async () => {
    const t = setup();
    t.h.hold("addTrack").reject(new Error("wss://203.0.113.7/?access_token=secret"));
    await expect(t.wrapper.publishAudio(t.track)).rejects.toThrow(/^publish_failed$/);
  });

  test("a publish that answers late is refused without waiting for the unpublish", async () => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track);
    await settle();
    void t.wrapper.disconnect();
    t.h.room.localParticipant.unpublishTrack = never;
    gate.resolve();
    await expect(result).rejects.toThrow("publish_revoked");
    expect(t.track.raw.readyState).toBe("ended");
  });

  test("when the SDK disconnect failed, a late publish asks for the disconnect again", async () => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track);
    await settle();
    const disconnect = t.h.room.disconnect;
    t.h.room.disconnect = () => Promise.reject(new Error("native"));
    await expect(Promise.resolve(t.wrapper.disconnect())).rejects.toThrow("native");
    expect(t.track.raw.readyState).toBe("ended"); // stopped before the disconnect that failed
    t.h.room.disconnect = disconnect;
    gate.resolve();
    await expect(result).rejects.toThrow("publish_revoked");
    await settle();
    expectShutDown(t.h, t.track);
  });
});

describe("a lost or reconnecting room", () => {
  test("is reported once, for a reconnect or a disconnect, never for the first connect", () => {
    const t = setup();
    const sdkListeners = t.h.room.listenerCount("connectionStateChanged");
    let lost = 0;
    const off = t.wrapper.onDisconnected(() => (lost += 1));
    t.h.room.setAndEmitConnectionState("connecting");
    t.h.room.setAndEmitConnectionState("connected");
    expect(lost).toBe(0);
    t.h.room.setAndEmitConnectionState("signalReconnecting");
    expect(t.wrapper.connected).toBe(false);
    t.h.room.setAndEmitConnectionState("connected");
    t.h.room.emit("disconnected");
    expect(lost).toBe(1);
    off();
    expect(t.h.room.listenerCount("connectionStateChanged")).toBe(sdkListeners);
  });

  test.each(["reconnecting", "signalReconnecting"])("%s during a publish stops the track, and a late success is dropped", async (state) => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track);
    await settle();
    t.h.room.setAndEmitConnectionState(state);
    expect(t.track.raw.readyState).toBe("ended");
    t.h.room.setAndEmitConnectionState("connected");
    gate.resolve();
    await expect(result).rejects.toThrow("publish_revoked");
    await settle();
    expectShutDown(t.h, t.track);
  });

  test("an SDK disconnect during a publish stops the pending track", async () => {
    const t = setup();
    t.h.hold("addTrack");
    void t.wrapper.publishAudio(t.track).catch(() => undefined);
    await settle();
    t.h.room.emit("disconnected");
    expect(t.track.raw.readyState).toBe("ended");
  });

  test("a reconnect in a published call reaches the call adapter, which stops the track before it disconnects", async () => {
    const t = await joinedChain();
    t.join.beginCapture();
    await settle();
    let notified = 0;
    t.join.subscribe(() => (notified += 1));
    t.h.room.setAndEmitConnectionState("reconnecting");
    expect(notified).toBe(1);
    expect(t.join.state().roomConnected).toBe(false);
    t.join.release();
    await settle();
    expectShutDown(t.h, t.track);
  });
});

describe("mute", () => {
  test("mutes and unmutes the same publication of the same track, reporting each change", async () => {
    const getUserMedia = jest.fn();
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    const t = await published();
    const { raw } = t.track;
    await t.publication.setMuted(true);
    expect([t.publication.muted, t.publication.sdkTrackMuted, raw.enabled]).toEqual([true, true, false]);
    const afterMute = t.changes.count;
    await t.publication.setMuted(false);
    expect([t.publication.muted, t.publication.sdkTrackMuted, raw.enabled]).toEqual([false, false, true]);
    expect(afterMute).toBeGreaterThan(0);
    expect(t.changes.count).toBeGreaterThan(afterMute);
    expect(t.h.log.filter((line) => line.startsWith("engine:mute"))).toEqual(["engine:mute:true", "engine:mute:false"]);
    expect(sdkPublications(t.h)).toEqual([t.sdkPublication]);
    expect(t.sdkPublication.track.mediaStreamTrack).toBe(raw);
    expect(t.h.reached("createSender")).toBe(1);

    raw.dispatchEvent({ type: "ended" }); // the SDK reopens a track it manages itself; this one is ours
    await settle();
    await t.publication.setMuted(false);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  test("an unmute from the server is blocked before it can enable the track while the user wants to be muted", async () => {
    const t = await published();
    await t.publication.setMuted(true);
    const before = t.h.native.calls.length;
    const enabledAfterUnmute: boolean[] = [];
    // registered after the wrapper's own listener, so it sees what that listener left in the same turn
    t.sdkPublication.track.on("unmuted", () => enabledAfterUnmute.push(t.track.raw.enabled));
    await t.sdkPublication.unmute(); // what the SDK runs for a server `RemoteMute(false)`
    expect(enabledAfterUnmute).toEqual([]);
    expect(t.h.native.calls.slice(before)).not.toContain(`enabled:${t.track.id}:true`);
    expect(t.track.raw.enabled).toBe(false);
    await settle();
    expect(t.publication.muted).toBe(true);
  });

  test("after a disconnect an unmute does nothing, even while the SDK still has the publication", async () => {
    const t = await published();
    await t.publication.setMuted(true);
    t.h.room.disconnect = () => Promise.reject(new Error("native"));
    await expect(Promise.resolve(t.wrapper.disconnect())).rejects.toThrow("native");
    const before = t.h.native.calls.length;
    await t.publication.setMuted(false);
    expect(t.h.native.calls.slice(before)).toEqual([]);
    expect(t.publication.muted).toBe(true);
    expect(t.h.log).not.toContain("engine:mute:false");
  });
});

describe("changes the connected check needs", () => {
  const changed: [string, (t: Awaited<ReturnType<typeof published>>) => unknown][] = [
    ["a server unpublish", (t) => t.h.room.localParticipant.handleLocalTrackUnpublished({ trackSid: t.sdkPublication.trackSid })],
    ["the native track ending", (t) => t.track.raw.dispatchEvent({ type: "ended" })],
    ["the SDK pausing the upstream", (t) => t.sdkPublication.track.pauseUpstream().catch(() => undefined)],
  ];

  test.each(changed)("%s is reported as muted", async (_name, act) => {
    const t = await published();
    act(t);
    await settle();
    expect(t.changes.count).toBeGreaterThan(0);
    expect(t.publication.sdkTrackMuted).toBe(true);
  });

  test("a server unpublish stops the track", async () => {
    const t = await published();
    t.h.room.localParticipant.handleLocalTrackUnpublished({ trackSid: t.sdkPublication.trackSid });
    await settle();
    expect(t.h.log).toContain(`track:stop:${t.track.id}`);
    expect(t.publication.muted).toBe(true);
  });

  test("an unsubscribed listener hears nothing", async () => {
    const t = await published();
    t.off();
    await t.publication.setMuted(true);
    expect(t.changes.count).toBe(0);
  });

  test("unpublish stops the track first, removes that publication and ignores one it did not make", async () => {
    const t = await published();
    await t.wrapper.unpublish({ ...t.publication });
    expect(sdkPublications(t.h)).toHaveLength(1);
    expect(t.track.raw.readyState).toBe("live");
    await t.wrapper.unpublish(t.publication);
    expect(t.h.log.indexOf(`track:stop:${t.track.id}`)).toBeLessThan(t.h.log.indexOf("engine:removeTrack"));
    expect(sdkPublications(t.h)).toHaveLength(0);
    expect(t.publication.muted).toBe(true);
  });
});

describe("transport statistics of the publishing connection", () => {
  const ADDRESS = "203.0.113.7";
  const entries = [
    ["T01", { type: "transport", selectedCandidatePairId: "CP1" }],
    ["CP1", { type: "candidate-pair", localCandidateId: "L1", remoteCandidateId: "R1", state: "succeeded" }],
    ["L1", { type: "local-candidate", candidateType: "host" }],
    ["R1", { type: "remote-candidate", protocol: "tcp", port: 7881, address: ADDRESS, ip: ADDRESS }],
  ];

  test("reads only the transport and remote port of our own published track", async () => {
    const t = setup();
    t.h.setStats(entries);
    await expect(t.wrapper.readPublishTransport()).resolves.toBeNull();
    await t.wrapper.publishAudio(t.track);
    await expect(t.wrapper.readPublishTransport()).resolves.toEqual({ transport: "tcp", remotePort: 7881 });
  });

  test("is null once the room is lost, although the publication and its sender are still there", async () => {
    const t = setup();
    t.h.setStats(entries);
    await t.wrapper.publishAudio(t.track);
    t.h.room.setAndEmitConnectionState("reconnecting");
    expect(sdkPublications(t.h)).toHaveLength(1);
    await expect(t.wrapper.readPublishTransport()).resolves.toBeNull();
  });

  test("is null, with no error text, when the statistics fail and after the disconnect", async () => {
    const t = setup();
    await t.wrapper.publishAudio(t.track);
    t.h.failStats(new Error(ADDRESS));
    await expect(t.wrapper.readPublishTransport()).resolves.toBeNull();
    t.h.setStats(entries);
    await t.wrapper.disconnect();
    await expect(t.wrapper.readPublishTransport()).resolves.toBeNull();
  });
});

describe("publish bounds and engine listener cleanup", () => {
  test("F-T-039-105 engine localTrackUnpublished listener is removed once publish settles", async () => {
    const h = sdk.harness();
    const engine = (h.room as unknown as { engine: { listenerCount(event: string): number } }).engine;
    const before = engine.listenerCount("localTrackUnpublished");
    const wrapper = createSdkMediaRoom(h.room);
    await wrapper.publishAudio(h.captureTrack("cleanup105"));
    expect(engine.listenerCount("localTrackUnpublished")).toBe(before);
    await wrapper.disconnect();
  });

  test("F-T-039-106 without a video codec advertised, the 8 s timer stops and disconnects before the SDK timeout", async () => {
    const h = sdk.harness();
    let fireTimer: (() => void) | undefined;
    let scheduledMs = 0;
    const wrapper = createSdkMediaRoom(h.room, {
      schedule: (run, delayMs) => {
        scheduledMs = delayMs;
        fireTimer = run;
        return () => {
          fireTimer = undefined;
        };
      },
    });
    const track = h.captureTrack("timeout-no-video");
    const gate = h.hold("addTrack");
    const pending = wrapper.publishAudio(track);
    await settle();
    expect(scheduledMs).toBe(8_000);
    expect(h.reached("addTrack")).toBe(1);
    expect(h.reached("negotiate")).toBe(0);
    fireTimer?.();
    await expect(pending).rejects.toThrow("publish_failed");
    await settle();
    expect(track.live).toBe(false);
    expect(h.closed()).toBe(true);
    expect(h.log.indexOf(`track:stop:${track.id}`)).toBeGreaterThanOrEqual(0);
    expect(h.log.indexOf(`track:stop:${track.id}`)).toBeLessThan(h.log.indexOf("room:disconnect"));
    // Late answer after timeout goes through the closed path.
    gate.resolve();
    await settle();
    expect(track.live).toBe(false);
    expect(h.closed()).toBe(true);
  });

  test("F-T-039-101 when local.mute() rejects, the raw track is off and a later user unmute works", async () => {
    const t = await published();
    const local = t.sdkPublication.track as unknown as { mute(): Promise<unknown> };
    const realMute = local.mute.bind(local);
    local.mute = () => Promise.reject(new Error("mute failed"));
    await expect(t.publication.setMuted(true)).rejects.toThrow("mute failed");
    expect(t.track.raw.enabled).toBe(false);
    local.mute = realMute;
    await t.publication.setMuted(false);
    expect(t.track.raw.enabled).toBe(true);
    expect(t.publication.muted).toBe(false);
  });

  test("F-T-039-201 if the 8 s timer fires first, a subsequent unpublish event keeps publish_failed", async () => {
    const h = sdk.harness();
    let fireTimer: (() => void) | undefined;
    const wrapper = createSdkMediaRoom(h.room, {
      schedule: (run) => {
        fireTimer = run;
        return () => {
          fireTimer = undefined;
        };
      },
    });
    const track = h.captureTrack("timer-first-201");
    const gate = h.hold("negotiate");
    const pending = wrapper.publishAudio(track);
    await settle();
    fireTimer?.();
    const engine = h.room as unknown as { engine: { emit(event: string, payload: object): boolean } };
    engine.engine.emit("localTrackUnpublished", { trackSid: "TR_1" });
    gate.resolve();
    await expect(pending).rejects.toThrow("publish_failed");
    await settle();
    expect(track.live).toBe(false);
    expect(h.closed()).toBe(true);
  });

  test("F-T-039-101 a raw track without an enabled getter/setter pair on its prototype fails closed", async () => {
    const h = sdk.harness();
    const wrapper = createSdkMediaRoom(h.room);
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, {
      kind: "audio",
      readyState: "live",
      enabled: true,
    });
    let stopped = false;
    const track = {
      id: "bare",
      mediaStreamTrack: bare as unknown as MediaStreamTrack,
      live: true,
      enabled: true,
      nativeMuted: false,
      stop: () => {
        stopped = true;
      },
      setEnabled: () => undefined,
      onChange: () => () => undefined,
    };
    await expect(wrapper.publishAudio(track)).rejects.toThrow("capture_unavailable");
    expect(stopped).toBe(true);
    expect(h.reached("addTrack")).toBe(0);
  });
});
