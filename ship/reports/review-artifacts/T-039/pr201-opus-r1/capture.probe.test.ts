/**
 * @jest-environment node
 *
 * Opus round-1 probes for PR #201 (head 4e493272), capture bridge with the REAL `MediaStreamTrack` class of
 * `@livekit/react-native-webrtc`, through the real `sdkMediaRoom.ts` and `liveKitMedia.ts`. Copy to
 * `apps/mobile/__tests__/`. "F-T-039-444" is RED on that head, the others are GREEN.
 */
const nativeCalls: string[] = [];
jest.mock("react-native", () => ({
  NativeModules: {
    LKRNWebRTCModule: {
      mediaStreamTrackSetEnabled: (_pc: number, id: string, on: boolean) => void nativeCalls.push(`enabled:${id}:${on}`),
      mediaStreamTrackRelease: (id: string) => void nativeCalls.push(`release:${id}`),
      addListener: () => undefined,
      removeListeners: () => undefined,
    },
  },
  NativeEventEmitter: class {
    addListener() {
      return { remove: () => undefined };
    }
  },
  Platform: { OS: "android" },
}));

import MediaStreamTrack from "@livekit/react-native-webrtc/lib/commonjs/MediaStreamTrack";
import { Event } from "@livekit/react-native-webrtc/lib/commonjs/vendor/event-target-shim";

import { createAndroidCapture, type MediaStreamTrackLike } from "../src/calls/androidCapture";
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import type { PublishableCaptureTrack } from "../src/calls/mediaTypes";
import { createSdkMediaRoom, type SdkRoomLike } from "../src/calls/sdkMediaRoom";

let n = 0;
const realTrack = () =>
  new MediaStreamTrack({ id: `t${(n += 1)}`, kind: "audio", remote: false, constraints: {}, enabled: true, settings: {}, peerConnectionId: -1, readyState: "live" });
const captureOf = (make: () => unknown) =>
  createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: async () => ({ getTracks: () => [make() as MediaStreamTrackLike] }) });
const live = () => new AbortController().signal;
const flush = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

beforeEach(() => void (nativeCalls.length = 0));

test("the real track: every listener hears ended, mute and unmute once each, and stop disables then releases", async () => {
  const raw = realTrack();
  const track = (await captureOf(() => raw).acquire({ leaseId: 1, signal: live() }))!;
  const heard: string[] = [];
  const offs = ["a", "b", "c"].map((name) => track.onChange(() => void heard.push(name)));
  for (const type of ["mute", "unmute", "ended"] as const) (raw as unknown as { dispatchEvent(e: unknown): void }).dispatchEvent(new Event(type));
  expect(heard.join("")).toBe("abcabcabc");
  offs[1]!();
  heard.length = 0;
  track.stop();
  track.stop();
  expect(heard.join("")).toBe("ac");
  expect(track.live).toBe(false);
  expect(nativeCalls).toEqual([`enabled:${raw.id}:false`, `release:${raw.id}`]);
});

test("fact for the phone test: a local track of this library can never report nativeMuted", () => {
  const raw = realTrack();
  expect(() => raw._setMutedInternal(true)).toThrow("Track is not remote!");
  expect(raw.muted).toBe(false);
});

test("F-T-039-444 a second stop tries again when the first one threw", async () => {
  const raw = realTrack();
  const stop = raw.stop.bind(raw);
  let first = true;
  raw.stop = () => {
    if (first) {
      first = false;
      throw new Error("bridge");
    }
    stop();
  };
  const track = (await captureOf(() => raw).acquire({ leaseId: 1, signal: live() }))!;
  track.stop();
  track.stop();
  expect(track.live).toBe(false);
});

function sdkRoom() {
  const handlers = new Map<string, Set<(...a: unknown[]) => void>>();
  const on = (e: string, h: (...a: unknown[]) => void) => void (handlers.get(e) ?? handlers.set(e, new Set()).get(e)!).add(h);
  const off = (e: string, h: (...a: unknown[]) => void) => void handlers.get(e)?.delete(h);
  const publications = new Map<string, { track: unknown }>();
  const state = { value: "disconnected", published: [] as unknown[], disconnects: 0 };
  let hold: Promise<void> = Promise.resolve();
  const room = {
    get state() {
      return state.value;
    },
    engine: { on, off },
    on,
    off,
    connect: async () => void (state.value = "connected"),
    disconnect: async () => void ((state.value = "disconnected"), (state.disconnects += 1)),
    localParticipant: {
      trackPublications: publications,
      publishTrack: async (raw: { enabled: boolean }) => {
        state.published.push(raw);
        await hold;
        const local = {
          isMuted: false,
          isUpstreamPaused: false,
          mute: async () => void ((local.isMuted = true), (raw.enabled = false)),
          unmute: async () => void ((local.isMuted = false), (raw.enabled = true)),
          getRTCStatsReport: async () => undefined,
          on: () => undefined,
          off: () => undefined,
        };
        publications.set("p", { track: local });
        return { track: local };
      },
      unpublishTrack: async () => undefined,
    },
  };
  return { room: room as unknown as SdkRoomLike, state, hold: (p: Promise<void>) => void (hold = p) };
}

const ack = (sessionActive: boolean) => async () => ({ applied: true, sessionActive, route: "default" as const });
const audio = () => createAudioQueue({ start: ack(true), stop: ack(false), setRoute: ack(true) });

async function call(raws: MediaStreamTrack[], fake = sdkRoom(), gum?: () => Promise<void>) {
  const media = createLiveKitMedia({
    sessionId: "S",
    environment: "development",
    createRoom: () => createSdkMediaRoom(fake.room, { schedule: () => () => undefined }),
    audio: audio(),
    capture: createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => {
        const raw = realTrack();
        raws.push(raw);
        await gum?.();
        return { getTracks: () => [raw as unknown as MediaStreamTrackLike] };
      },
    }),
    captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => 0,
  });
  const join = await media.join({
    callId: "C",
    gen: 1,
    signal: live(),
    token: async () => ({ token: "x.y.z", serverUrl: "ws://127.0.0.1:7880", expiresAtMs: 30_000 }),
  } as never);
  return { join, fake };
}

test("the real track goes through #194: raw object published, muted for the user, server cannot unmute, stop at release, new track per call", async () => {
  const raws: MediaStreamTrack[] = [];
  const one = await call(raws);
  one.join.beginCapture(2);
  await flush();
  expect(one.fake.state.published).toEqual([raws[0]]);
  expect(one.join.state().publication).toMatchObject({ trackLive: true, trackEnabled: true, nativeMuted: false, owned: true });
  await one.join.setMuted(true);
  raws[0]!.enabled = true; // what a server unmute already under way does
  expect(raws[0]!.enabled).toBe(false);
  await one.join.setMuted(false);
  expect(raws[0]!.enabled).toBe(true);
  one.join.release();
  expect(raws[0]!.readyState).toBe("ended"); // in the same turn
  raws[0]!.enabled = true;
  expect(raws[0]!.enabled).toBe(false);
  const two = await call(raws);
  two.join.beginCapture(2);
  await flush();
  expect(raws).toHaveLength(2);
  expect(raws[1]).not.toBe(raws[0]);
  expect(two.join.state().publication).toMatchObject({ trackLive: true, trackEnabled: true });
});

test.each(["getUserMedia", "publish"] as const)("release while %s is pending leaves the real track ended", async (where) => {
  const raws: MediaStreamTrack[] = [];
  let go!: () => void;
  const gate = new Promise<void>((resolve) => (go = resolve));
  const fake = sdkRoom();
  if (where === "publish") fake.hold(gate);
  const { join } = await call(raws, fake, where === "getUserMedia" ? () => gate : undefined);
  join.beginCapture(2);
  await flush();
  join.release();
  go();
  await flush();
  expect(raws).toHaveLength(1);
  expect(raws[0]!.readyState).toBe("ended");
  expect(raws[0]!.enabled).toBe(false);
  expect(fake.state.disconnects).toBeGreaterThan(0);
  expect(fake.state.published).toHaveLength(where === "publish" ? 1 : 0);
});

test("a track refused by type: PublishableCaptureTrack is what the room reads", async () => {
  const raw = realTrack();
  const track = (await captureOf(() => raw).acquire({ leaseId: 1, signal: live() })) as PublishableCaptureTrack;
  expect(track.mediaStreamTrack).toBe(raw);
});
