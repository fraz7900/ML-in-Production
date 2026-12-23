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
});
