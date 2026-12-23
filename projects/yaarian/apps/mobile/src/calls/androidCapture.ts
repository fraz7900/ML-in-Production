import type { CaptureBridge, PublishableCaptureTrack } from "./mediaTypes";

/** The slice of WebRTC `MediaStreamTrack` read by this capture bridge. */
export interface MediaStreamTrackLike {
  readonly id: string;
  readonly kind: string;
  readonly readyState: string;
  enabled: boolean;
  readonly muted: boolean;
  stop(): void;
  addEventListener(event: string, listener: () => void): void;
  removeEventListener(event: string, listener: () => void): void;
}

export interface MediaStreamLike {
  getTracks(): readonly MediaStreamTrackLike[];
  /** Optional so plain fakes work; real WebRTC `MediaStream` detaches without disposing the track when passed `false`. */
  release?(releaseTracks?: boolean): void;
}

export interface AndroidCaptureDeps {
  requestMicrophonePermission(): Promise<string>;
  getUserMedia(constraints: { audio: true; video: false }): Promise<MediaStreamLike>;
}

const TRACK_EVENTS = ["ended", "mute", "unmute"] as const;

function stopSafely(track: MediaStreamTrackLike): void {
  try {
    track.stop();
  } catch {
    // never log track id or library error text; keep stopping remaining tracks
  }
}

function stopAll(tracks: readonly MediaStreamTrackLike[]): void {
  for (const track of tracks) stopSafely(track);
}

/**
 * Detaches the track and removes the stream from native `localStreams` (`MediaStream.ts:156-168`,
 * `WebRTCModule.java:971-981`), while keeping the returned track alive until `track.stop()` (F-T-039-464).
 */
function releaseStream(stream: MediaStreamLike): void {
  try {
    stream.release?.(false);
  } catch {
    // never log stream id or library error text
  }
}

function wrapTrack(raw: MediaStreamTrackLike): PublishableCaptureTrack {
  let stopNotified = false;
  let attached = false;
  let listeners: (() => void)[] = [];
  const notify = (): void => {
    // F-T-039-501: once raw is no longer live (e.g. native 'ended'), a later stop notifies no second time.
    if (raw.readyState !== "live") stopNotified = true;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // F-T-039-466: one throwing listener must not block others or log error text
      }
    }
  };
  const detachIfEmpty = (): void => {
    if (!attached || listeners.length > 0) return;
    attached = false;
    for (const event of TRACK_EVENTS) raw.removeEventListener(event, notify);
  };

  return {
    get id(): string {
      return raw.id;
    },
    get live(): boolean {
      return raw.readyState === "live";
    },
    get enabled(): boolean {
      return raw.enabled;
    },
    get nativeMuted(): boolean {
      // F-T-039-449: on Android, native code never sends mute, unmute or ended for the microphone; phone tests read dumpsys.
      return raw.muted;
    },
    get mediaStreamTrack(): MediaStreamTrack {
      return raw as unknown as MediaStreamTrack;
    },
    stop: () => {
      if (raw.readyState === "live") stopSafely(raw);
      // F-T-039-482: notify once when the track stops being live (including if someone else ended it or a prior stop threw).
      if (raw.readyState !== "live" && !stopNotified) {
        stopNotified = true;
        notify();
      }
    },
    setEnabled: (enabled: boolean) => {
      raw.enabled = enabled;
      notify();
    },
    onChange: (listener: () => void) => {
      let active = true;
      const entry = (): void => {
        if (active) listener();
      };
      listeners = [...listeners, entry];
      if (!attached) {
        attached = true;
        for (const event of TRACK_EVENTS) raw.addEventListener(event, notify);
      }
      return () => {
        if (!active) return;
        active = false;
        listeners = listeners.filter((item) => item !== entry);
        detachIfEmpty();
      };
    },
  };
}

/**
 * Development-only JavaScript `CaptureBridge` for Android (D-272).
 *
 * Callers must pass dependencies explicitly; the real library bindings live only behind the single gate in
 * `nativeBridges.ts` (F-T-039-462). On Android, `getUserMedia` creates a source and track without opening the
 * microphone (`GetUserMediaImpl.java:123-160, 238-279`); publishing the track opens the microphone. Never requests
 * video, never calls `setMicrophoneEnabled`, and never calls `createLocalAudioTrack`.
 */
export function createAndroidCapture(deps: AndroidCaptureDeps): CaptureBridge {
  return {
    requestPermission: async () => {
      try {
        return (await deps.requestMicrophonePermission()) === "granted" ? "granted" : "denied";
      } catch {
        return "denied";
      }
    },
    acquire: async ({ signal }) => {
      if (signal.aborted) return null;
      let stream: MediaStreamLike;
      let tracks: readonly MediaStreamTrackLike[];
      try {
        stream = await deps.getUserMedia({ audio: true, video: false });
        tracks = stream.getTracks();
      } catch {
        return null; // never log track id or library error text
      }
      const raw = tracks[0];
      if (signal.aborted || tracks.length !== 1 || raw === undefined || raw.kind !== "audio" || raw.readyState !== "live") {
        releaseStream(stream); // F-T-039-542: detach before stopping tracks so Android never logs a missing track id
        stopAll(tracks);
        return null;
      }
      releaseStream(stream);
      return wrapTrack(raw);
    },
  };
}
