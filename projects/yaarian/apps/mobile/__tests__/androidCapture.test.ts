import { createAndroidCapture, type MediaStreamLike, type MediaStreamTrackLike } from "../src/calls/androidCapture";
import type { PublishableCaptureTrack } from "../src/calls/mediaTypes";

function makeFakeTrack(kind: "audio" | "video" = "audio", id = "track-secret-id"): MediaStreamTrackLike & {
  stopCount: number;
  emit(event: string): void;
  setMuted(muted: boolean): void;
} {
  let readyState: "live" | "ended" = "live";
  let enabled = true;
  let muted = false;
  let stopCount = 0;
  const listeners = new Map<string, Set<() => void>>();

  return {
    id,
    kind,
    get readyState() {
      return readyState;
    },
    get enabled() {
      return enabled;
    },
    set enabled(value: boolean) {
      enabled = value;
    },
    get muted() {
      return muted;
    },
    get stopCount() {
      return stopCount;
    },
    stop() {
      stopCount += 1;
      readyState = "ended";
      enabled = false;
    },
    addEventListener(event: string, listener: () => void) {
      const set = listeners.get(event) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(event, set);
    },
    removeEventListener(event: string, listener: () => void) {
      listeners.get(event)?.delete(listener);
    },
    emit(event: string) {
      for (const listener of listeners.get(event) ?? []) listener();
    },
    setMuted(value: boolean) {
      muted = value;
    },
  };
}

function makeStream(...tracks: MediaStreamTrackLike[]): MediaStreamLike {
  return { getTracks: () => tracks };
}

describe("androidCapture", () => {
  test.each(["denied", "never_ask_again", "unexpected"])("requestPermission maps %s to denied", async (raw) => {
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => raw,
      getUserMedia: async () => {
        throw new Error("should not be called");
      },
    });
    await expect(capture.requestPermission()).resolves.toBe("denied");
  });

  test("requestPermission returns granted only for granted", async () => {
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(),
    });
    await expect(capture.requestPermission()).resolves.toBe("granted");
  });

  test("acquire returns null without calling getUserMedia if already aborted", async () => {
    const getUserMedia = jest.fn(async () => makeStream(makeFakeTrack("audio")));
    const capture = createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia });
    const controller = new AbortController();
    controller.abort();

    const track = await capture.acquire({ leaseId: 1, signal: controller.signal });

    expect(track).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  test("acquire stops every track and returns null if aborted while getUserMedia is pending", async () => {
    const raw = makeFakeTrack("audio");
    let resolveMedia!: (stream: MediaStreamLike) => void;
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: () =>
        new Promise<MediaStreamLike>((resolve) => {
          resolveMedia = resolve;
        }),
    });
    const controller = new AbortController();
    const pending = capture.acquire({ leaseId: 1, signal: controller.signal });
    controller.abort();
    resolveMedia(makeStream(raw));

    expect(await pending).toBeNull();
    expect(raw.stopCount).toBe(1);
    expect(raw.readyState).toBe("ended");
  });

  test("acquire stops every track and returns null if stream contains a video track or more than one track", async () => {
    const audio = makeFakeTrack("audio");
    const video = makeFakeTrack("video");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(audio, video),
    });

    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
    expect(audio.stopCount).toBe(1);
    expect(video.stopCount).toBe(1);
  });

  test("acquire stops every track and returns null if stream has no tracks", async () => {
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(),
    });
    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
  });

  test("acquire requests audio-only constraints and returns a PublishableCaptureTrack with real state and idempotent stop", async () => {
    const raw = makeFakeTrack("audio");
    const getUserMedia = jest.fn(async () => makeStream(raw));
    const capture = createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia });

    const track = (await capture.acquire({ leaseId: 1, signal: new AbortController().signal })) as PublishableCaptureTrack | null;

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(track).not.toBeNull();
    if (track === null) return;
    expect(track.mediaStreamTrack).toBe(raw);
    expect(track.live).toBe(true);
    expect(track.enabled).toBe(true);
    expect(track.nativeMuted).toBe(false);

    const listener = jest.fn();
    const off = track.onChange(listener);
    raw.setMuted(true);
    raw.emit("mute");
    expect(track.nativeMuted).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    track.setEnabled(false);
    expect(track.enabled).toBe(false);
    expect(raw.enabled).toBe(false);

    track.stop();
    track.stop(); // idempotent
    expect(raw.stopCount).toBe(1);
    expect(track.live).toBe(false);
    off();
  });

  test("acquire logs no track id or library error text when getUserMedia rejects", async () => {
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const capture = createAndroidCapture({
        requestMicrophonePermission: async () => "granted",
        getUserMedia: async () => Promise.reject(new Error("SECRET_TRACK_ID_12345")),
      });

      expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  test("acquire returns null without leaking error text when stream.getTracks throws", async () => {
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => ({
        getTracks: () => {
          throw new Error("SECRET_GET_TRACKS_ERROR");
        },
      }),
    });

    await expect(capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
  });

  test("onChange registers notify once on the raw track, removes once on last unsubscribe, and double unsubscribe is a no-op", async () => {
    const raw = makeFakeTrack("audio");
    const addSpy = jest.spyOn(raw, "addEventListener");
    const removeSpy = jest.spyOn(raw, "removeEventListener");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });

    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track).not.toBeNull();
    if (track === null) return;

    const first = jest.fn();
    const second = jest.fn();
    const offFirst = track.onChange(first);
    const offSecond = track.onChange(second);
    // Three events ("ended", "mute", "unmute"), registered once total even with two listeners.
    expect(addSpy).toHaveBeenCalledTimes(3);

    offFirst();
    offFirst(); // double unsubscribe must be a no-op
    expect(removeSpy).toHaveBeenCalledTimes(0);

    raw.emit("mute");
    expect(first).toHaveBeenCalledTimes(0);
    expect(second).toHaveBeenCalledTimes(1);

    offSecond();
    expect(removeSpy).toHaveBeenCalledTimes(3);
  });

  // F-T-039-444 & F-T-039-482: retry stop if raw stayed live; notify once when the track stops being live.
  test("F-T-039-444: stop retries if a prior stop threw while raw remained live, and notifies listeners once when no longer live", async () => {
    let attempts = 0;
    const raw = makeFakeTrack("audio");
    const origStop = raw.stop.bind(raw);
    raw.stop = () => {
      attempts += 1;
      if (attempts === 1) throw new Error("stop_failed_once");
      origStop();
    };
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });
    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track).not.toBeNull();
    if (track === null) return;

    const listener = jest.fn();
    track.onChange(listener);
    track.stop();
    expect(track.live).toBe(true);
    expect(listener).toHaveBeenCalledTimes(0);

    track.stop();
    expect(track.live).toBe(false);
    expect(attempts).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);

    track.stop(); // now ended: must return early
    expect(attempts).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test("F-T-039-482: if raw was ended by someone else (no event), stop notifies listeners once", async () => {
    const raw = makeFakeTrack("audio");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });
    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track).not.toBeNull();
    if (track === null) return;

    const heard: boolean[] = [];
    track.onChange(() => void heard.push(track.live));
    raw.stop();
    track.stop();
    track.stop();
    expect(heard).toEqual([false]);
  });

  // F-T-039-446: C03, C04, C06, C08, C09, C10, C11, C12
  test("F-T-039-446: requestPermission maps a thrown error to denied", async () => {
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => Promise.reject(new Error("perm_boom")),
      getUserMedia: async () => makeStream(),
    });
    await expect(capture.requestPermission()).resolves.toBe("denied");
  });

  test("F-T-039-446: acquire refuses two audio tracks and stops both", async () => {
    const first = makeFakeTrack("audio", "a1");
    const second = makeFakeTrack("audio", "a2");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(first, second),
    });
    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
    expect(first.stopCount).toBe(1);
    expect(second.stopCount).toBe(1);
  });

  test("F-T-039-446: acquire refuses a single video track and stops it", async () => {
    const video = makeFakeTrack("video", "v1");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(video),
    });
    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
    expect(video.stopCount).toBe(1);
  });

  test("F-T-039-446: refusal stops remaining tracks even when an earlier track.stop throws", async () => {
    const first = makeFakeTrack("audio", "a1");
    const second = makeFakeTrack("video", "v1");
    first.stop = () => {
      throw new Error("stop_boom");
    };
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(first, second),
    });
    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
    expect(second.stopCount).toBe(1);
  });

  test("F-T-039-446: onChange notifies on ended, unmute, setEnabled, and stop", async () => {
    const raw = makeFakeTrack("audio");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });
    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track).not.toBeNull();
    if (track === null) return;

    const listener = jest.fn();
    track.onChange(listener);
    raw.emit("ended");
    expect(listener).toHaveBeenCalledTimes(1);
    raw.emit("unmute");
    expect(listener).toHaveBeenCalledTimes(2);
    track.setEnabled(false);
    expect(listener).toHaveBeenCalledTimes(3);
    track.stop();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  // F-T-039-463: acquire must return null for a track that is already ended, and stop it.
  test("F-T-039-463: acquire refuses an already-ended audio track and stops it", async () => {
    const raw = makeFakeTrack("audio", "ended-1");
    raw.stop();
    const stopSpy = jest.spyOn(raw, "stop");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });
    expect(await capture.acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  // F-T-039-464: release the stream with release(false) so native localStreams does not leak, while the track stays live.
  test.each([false, true])("F-T-039-464: acquire detaches stream with release(false), abort=%s", async (abort) => {
    const raw = makeFakeTrack("audio");
    const release = jest.fn();
    const stream: MediaStreamLike = { getTracks: () => [raw], release };
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => stream,
    });
    const controller = new AbortController();
    const pending = capture.acquire({ leaseId: 1, signal: controller.signal });
    if (abort) controller.abort();
    const track = await pending;

    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(false);
    if (abort) {
      expect(track).toBeNull();
      expect(raw.readyState).toBe("ended");
    } else {
      expect(track?.live).toBe(true);
      track?.stop();
      expect(raw.readyState).toBe("ended");
    }
  });

  // F-T-039-466: a throwing listener must not keep other listeners from hearing it or log the error.
  test("F-T-039-466: a throwing listener does not suppress later listeners or log error text", async () => {
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const raw = makeFakeTrack("audio");
      const capture = createAndroidCapture({
        requestMicrophonePermission: async () => "granted",
        getUserMedia: async () => makeStream(raw),
      });
      const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
      expect(track).not.toBeNull();
      if (track === null) return;

      const second = jest.fn();
      track.onChange(() => {
        throw new Error("OBSERVER_SECRET");
      });
      track.onChange(second);
      expect(() => track.stop()).not.toThrow();
      expect(second).toHaveBeenCalledTimes(1);
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  // F-T-039-501: after a native 'ended' event, stop tells listeners no second time.
  test("F-T-039-501: an ended event followed by stop notifies listeners once", async () => {
    const raw = makeFakeTrack("audio");
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => makeStream(raw),
    });
    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track).not.toBeNull();
    if (track === null) return;

    const heard: boolean[] = [];
    track.onChange(() => void heard.push(track.live));
    raw.stop();
    raw.emit("ended");
    track.stop();
    expect(heard).toEqual([false]);
  });

  // F-T-039-464 with the library's real MediaStream class: stream released once, track lives until stop().
  test("F-T-039-464: real MediaStream is released once on acquire while its track stays live until stop", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NativeModules } = require("react-native") as typeof import("react-native");
    const mod = (NativeModules.LKRNWebRTCModule = {
      addListener: jest.fn(),
      removeListeners: jest.fn(),
      mediaStreamRelease: jest.fn(),
      mediaStreamTrackRelease: jest.fn(),
      mediaStreamRemoveTrack: jest.fn(),
      mediaStreamTrackSetEnabled: jest.fn(),
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Stream = require("@livekit/react-native-webrtc/lib/commonjs/MediaStream").default;
    const stream = new Stream({
      streamId: "s-real",
      streamReactTag: "s-real",
      tracks: [{ kind: "audio", readyState: "live", enabled: true, remote: false, id: "t-real" }],
    });
    const raw = stream.getTracks()[0];
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => stream,
    });

    const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(track?.live).toBe(true);
    expect(mod.mediaStreamRelease).toHaveBeenCalledTimes(1);
    expect(mod.mediaStreamRelease).toHaveBeenCalledWith("s-real");
    expect(mod.mediaStreamRemoveTrack).toHaveBeenCalledWith("s-real", -1, "t-real");
    expect(mod.mediaStreamTrackRelease).not.toHaveBeenCalled();

    track?.stop();
    expect(raw.readyState).toBe("ended");
    expect(mod.mediaStreamTrackRelease).toHaveBeenCalledWith("t-real");
  });

  // F-T-039-542: on abort, detach the stream BEFORE stopping its tracks so Android never logs a missing track id.
  test("F-T-039-542: abort detaches stream before releasing its track", async () => {
    const order: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NativeModules } = require("react-native") as typeof import("react-native");
    const mod = (NativeModules.LKRNWebRTCModule = {
      addListener: jest.fn(),
      removeListeners: jest.fn(),
      mediaStreamRelease: jest.fn(() => void order.push("streamRelease")),
      mediaStreamTrackRelease: jest.fn(() => void order.push("trackRelease")),
      mediaStreamRemoveTrack: jest.fn(() => void order.push("removeTrack")),
      mediaStreamTrackSetEnabled: jest.fn(),
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Stream = require("@livekit/react-native-webrtc/lib/commonjs/MediaStream").default;
    const stream = new Stream({
      streamId: "s-abort",
      streamReactTag: "s-abort",
      tracks: [{ kind: "audio", readyState: "live", enabled: true, remote: false, id: "t-abort" }],
    });
    const raw = stream.getTracks()[0];
    const capture = createAndroidCapture({
      requestMicrophonePermission: async () => "granted",
      getUserMedia: async () => stream,
    });
    const controller = new AbortController();
    const pending = capture.acquire({ leaseId: 1, signal: controller.signal });
    controller.abort();

    expect(await pending).toBeNull();
    expect(raw.readyState).toBe("ended");
    expect(mod.mediaStreamRemoveTrack).toHaveBeenCalledTimes(1);
    expect(mod.mediaStreamRelease).toHaveBeenCalledTimes(1);
    expect(mod.mediaStreamTrackRelease).toHaveBeenCalledTimes(1);
    expect(order.indexOf("removeTrack")).toBeLessThan(order.indexOf("trackRelease"));
  });
});
