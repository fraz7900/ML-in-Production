/**
 * @jest-environment node
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createCallRuntime } from "../src/calls/callRuntime";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { readSelectedTransport } from "../src/calls/liveKitStats";
import type { CaptureTrack } from "../src/calls/mediaTypes";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { EventBus } from "../src/events/bus";
import { FakeApi, FakeClock, FRIEND, ME, START_MS, incoming, ringing, settle as settleApi, view } from "../test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../test-support/mediaFakes";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
let n = 0;
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

function parts() {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack(`probe${(n += 1)}`);
  const native = {
    createRoom: () => wrapper,
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture: { requestPermission: () => Promise.resolve("granted" as const), acquire: () => Promise.resolve(track as CaptureTrack) },
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
  };
  return { h, wrapper, track, native };
}

async function call() {
  const p = parts();
  const clock = new FakeClock();
  const api = new FakeApi([], { mode: "auto", now: clock.now });
  const bus = new EventBus();
  const runtime = createCallRuntime({
    api, bus, selfId: ME, blockPeer: async () => undefined, native: p.native, now: clock.now, setTimer: clock.setTimer,
    acceptEnabled: true, captureEnabled: true,
  });
  const ring = incoming(clock);
  bus.publish(ringing(ring));
  runtime.controller.accept(runtime.controller.snapshot().gen, ring.id);
  await settleApi();
  api.last("accept").resolve(view({ ...ring, state: "accepted" }, true));
  return { ...p, api, runtime, controller: runtime.controller, ring };
}

const dead = (p: { h: ReturnType<typeof sdk.harness>; track: { raw: { readyState: string } } }) => [p.track.raw.readyState, p.h.closed(), p.h.room.localParticipant.trackPublications.size];

describe("whole call through the controller and the real SDK", () => {
  test.each(["reconnecting", "signalReconnecting"])("%s ends the call for both sides once and shuts down", async (state) => {
    const t = await call();
    await settle();
    expect(t.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
    t.h.room.setAndEmitConnectionState(state);
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error", connected: false });
    expect(t.track.raw.readyState).toBe("ended");
    t.h.room.setAndEmitConnectionState("connected");
    await settle();
    expect(dead(t)).toEqual(["ended", true, 0]);
    expect(t.api.of("end")).toHaveLength(1);
    expect(t.controller.snapshot().phase).toBe("ended");
  });

  test.each(["createSender", "addTrack", "negotiate"] as const)("block while %s is pending shuts down", async (step) => {
    const t = await call();
    const gate = t.h.hold(step);
    await settle();
    expect(t.h.reached(step)).toBe(1);
    void t.controller.blockPeer(FRIEND);
    expect(t.track.raw.readyState).toBe("ended");
    await settle();
    expect(dead(t)).toEqual(["ended", true, 0]);
    gate.resolve();
    await settle();
    expect(dead(t)).toEqual(["ended", true, 0]);
  });

  test("a screen subscriber that throws on the lost-room update does not keep the microphone", async () => {
    const t = await call();
    await settle();
    t.controller.subscribe(() => {
      throw new Error("ui");
    });
    try {
      t.h.room.setAndEmitConnectionState("reconnecting");
    } catch {
      // the SDK emitter may rethrow
    }
    await settle();
    expect(dead(t)).toEqual(["ended", true, 0]);
  });
});

describe("mute asked for before the publish finishes", () => {
  test("OBSERVE", async () => {
    const p = parts();
    const media = createLiveKitMedia({ sessionId: "S1", captureEnabled: true, now: () => START_MS, ...p.native });
    const join = await media.join(joinRequest());
    const gate = p.h.hold("negotiate");
    join.beginCapture();
    await settle();
    await join.setMuted(true); // resolves
    const during = { enabled: p.track.raw.enabled, live: p.track.raw.readyState, told: p.h.log.filter((l) => l.startsWith("engine:mute")) };
    gate.resolve();
    await settle();
    const after = { enabled: p.track.raw.enabled, told: p.h.log.filter((l) => l.startsWith("engine:mute")) };
    process.stdout.write(`MUTE during=${JSON.stringify(during)} after=${JSON.stringify(after)}\n`);
    join.release();
    await settle();
  });
});

describe("odd inputs", () => {
  test("OBSERVE a null raw track, and the same track published twice", async () => {
    const p = parts();
    const bad = { ...p.track, mediaStreamTrack: null } as unknown as CaptureTrack;
    const error = await p.wrapper.publishAudio(bad).catch((e: Error) => e.message);
    process.stdout.write(`NULLRAW error=${String(error)} stopped=${p.h.log.includes(`track:stop:${p.track.id}`)}\n`);
    const q = parts();
    await Promise.allSettled([q.wrapper.publishAudio(q.track), q.wrapper.publishAudio(q.track)]);
    process.stdout.write(`TWICE publications=${q.h.room.localParticipant.trackPublications.size} senders=${q.h.reached("createSender")}\n`);
    await q.wrapper.disconnect();
    expect(q.track.raw.readyState).toBe("ended");
  });
});

describe("statistics", () => {
  const base = (pair: object, extra: [string, object][] = [], transport: object = {}) =>
    new Map<string, object>([
      ["T", { type: "transport", selectedCandidatePairId: "P", ...transport }],
      ["P", { type: "candidate-pair", state: "succeeded", remoteCandidateId: "R", ...pair }],
      ["R", { type: "remote-candidate", protocol: "tcp", port: 7881 }],
      ...extra,
    ]);
  test("OBSERVE", () => {
    const out = {
      noLocalId: readSelectedTransport(base({})),
      localEntryMissing: readSelectedTransport(base({ localCandidateId: "L" })),
      localNoType: readSelectedTransport(base({ localCandidateId: "L" }, [["L", { type: "local-candidate", protocol: "udp" }]])),
      localUdpRemoteTcp: readSelectedTransport(base({ localCandidateId: "L" }, [["L", { type: "local-candidate", protocol: "udp", candidateType: "host" }]])),
      dtlsFailed: readSelectedTransport(base({}, [], { dtlsState: "failed", iceState: "disconnected" })),
      zeroBytes: readSelectedTransport(base({ bytesSent: 0 }, [], { bytesSent: 0 })),
    };
    process.stdout.write(`STATS ${JSON.stringify(out)}\n`);
  });
});
