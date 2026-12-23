/* The library's REAL track class, with only its native module faked. */
const mockNative = { disableThrows: 0, releaseThrows: 0, releases: 0 };
jest.mock("react-native", () => {
  const NativeModules = {
    LKRNWebRTCModule: {
      addListener: () => undefined,
      removeListeners: () => undefined,
      mediaStreamTrackSetEnabled: () => {
        if (mockNative.disableThrows > 0) {
          mockNative.disableThrows -= 1;
          throw new Error("disable");
        }
      },
      mediaStreamTrackRelease: () => {
        mockNative.releases += 1;
        if (mockNative.releaseThrows > 0) {
          mockNative.releaseThrows -= 1;
          throw new Error("release");
        }
      },
    },
  };
  class NativeEventEmitter {
    addListener() {
      return { remove: () => undefined };
    }
  }
  return { NativeModules, NativeEventEmitter, Platform: { OS: "android" } };
});
import { createAndroidCapture, type MediaStreamTrackLike } from "../src/calls/androidCapture";
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import type { PublishableCaptureTrack } from "../src/calls/mediaTypes";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeRoom, flush, joinRequest, type Log } from "../test-support/mediaFakes";
const RealTrack = require("@livekit/react-native-webrtc/lib/commonjs/MediaStreamTrack").default;
const { Event: ShimEvent } = require("@livekit/react-native-webrtc/lib/commonjs/vendor/event-target-shim");

type Raw = MediaStreamTrackLike & { dispatchEvent(e: unknown): boolean; _readyState: string };
const makeRaw = (): Raw =>
  new RealTrack({ id: "t", kind: "audio", remote: false, constraints: {}, enabled: true, settings: {}, peerConnectionId: -1, readyState: "live" });
const nativeEnds = (raw: Raw): void => {
  raw._readyState = "ended";
  raw.dispatchEvent(new ShimEvent("ended"));
};
const captureOf = (raw: Raw) =>
  createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: async () => ({ getTracks: () => [raw] }) });
beforeEach(() => {
  Object.assign(mockNative, { disableThrows: 0, releaseThrows: 0, releases: 0 });
});

describe("the track's stop notice", () => {
  const wrap = async (raw: Raw) => {
    const track = (await captureOf(raw).acquire({ leaseId: 1, signal: new AbortController().signal })) as PublishableCaptureTrack;
    const heard: boolean[] = [];
    track.onChange(() => void heard.push(track.live));
    return { track, heard };
  };

  test("normal stop, twice", async () => {
    const { track, heard } = await wrap(makeRaw());
    track.stop();
    track.stop();
    expect(heard).toEqual([false]);
    expect(mockNative.releases).toBe(1);
  });

  test("disable throws: silent while live, once when the retry ends it", async () => {
    mockNative.disableThrows = 1;
    const { track, heard } = await wrap(makeRaw());
    track.stop();
    expect(track.live).toBe(true);
    expect(heard).toEqual([]);
    track.stop();
    track.stop();
    expect(heard).toEqual([false]);
    expect(mockNative.releases).toBe(1);
  });

  test("release throws: ended, told once, no throw to the caller", async () => {
    mockNative.releaseThrows = 1;
    const { track, heard } = await wrap(makeRaw());
    expect(() => track.stop()).not.toThrow();
    track.stop();
    expect(heard).toEqual([false]);
  });

  test("someone else stopped the raw track", async () => {
    const raw = makeRaw();
    const { track, heard } = await wrap(raw);
    raw.stop();
    expect(heard).toEqual([]);
    track.stop();
    track.stop();
    expect(heard).toEqual([false]);
  });

  test("a listener that calls stop again does not loop", async () => {
    const { track } = await wrap(makeRaw());
    let n = 0;
    track.onChange(() => {
      n += 1;
      track.stop();
    });
    track.stop();
    expect(n).toBe(1);
  });

  test("INFO native 'ended' event first, then stop", async () => {
    const raw = makeRaw();
    const { track, heard } = await wrap(raw);
    nativeEnds(raw);
    track.stop();
    track.stop();
    process.stdout.write(`INFO ended-event-then-stop heard=${JSON.stringify(heard)}\n`);
    expect(heard.every((live) => !live)).toBe(true);
  });
});

describe("what the call session sees", () => {
  const live = async (raw: Raw, holdPublish = false) => {
    const log: Log = [];
    const room = new FakeRoom(log);
    room.holdPublish = holdPublish;
    const media = createLiveKitMedia({
      sessionId: "S1",
      environment: "production",
      createRoom: () => room,
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: captureOf(raw),
      captureEnabled: true,
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
      now: () => START_MS,
    });
    const session = await media.join(joinRequest());
    const seen: string[] = [];
    session.subscribe(() => {
      const s = session.state();
      seen.push(`${s.roomConnected ? "up" : "down"}/${s.publication === null ? "none" : s.publication.trackLive ? "live" : "ended"}`);
    });
    session.beginCapture();
    await flush();
    return { session, room, seen, raw };
  };

  test("release, normal", async () => {
    const t = await live(makeRaw());
    expect(t.seen).toEqual(["up/live"]);
    t.session.release();
    await flush();
    expect(t.seen).toEqual(["up/live", "down/ended"]);
    expect(t.raw.readyState).toBe("ended");
  });

  test("release while the first stop throws and the disconnect fails: stopped by the second stop", async () => {
    const t = await live(makeRaw());
    mockNative.disableThrows = 1;
    t.room.disconnectBehaviour = "reject";
    t.session.release();
    expect(t.session.state().roomConnected).toBe(false);
    await flush();
    expect(t.seen).toEqual(["up/live"]);
    expect(t.raw.readyState).toBe("ended");
  });

  test("INFO release while the first stop throws and the disconnect works", async () => {
    const t = await live(makeRaw());
    mockNative.disableThrows = 1;
    t.session.release();
    await flush();
    process.stdout.write(`INFO stop-threw-once, disconnect ok: raw=${t.raw.readyState} enabled=${t.raw.enabled} seen=${t.seen.join(",")}\n`);
    expect(t.session.state().roomConnected).toBe(false);
  });

  test("raw ended silently by someone else: state is read fresh, release tells once", async () => {
    const t = await live(makeRaw());
    t.raw.stop();
    expect(t.session.state().publication?.trackLive).toBe(false);
    t.session.release();
    await flush();
    expect(t.seen).toEqual(["up/live", "down/ended"]);
  });

  test("publish fails while stop throws: the session still hears that the call is down", async () => {
    const t = await live(makeRaw(), true);
    mockNative.disableThrows = 1;
    t.room.pendingPublish[0]?.reject(new Error("publish"));
    await flush();
    expect(t.seen.at(-1)).toBe("down/none");
    expect(t.raw.readyState).toBe("ended"); // fail() stops a second time
  });
});
