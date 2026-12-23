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

function wrapTrack(raw: MediaStreamTrackLike): PublishableCaptureTrack {
  let stopped = false;
  let listeners: (() => void)[] = [];
  const notify = (): void => {
    for (const listener of listeners) listener();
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
      return raw.muted;
    },
    get mediaStreamTrack(): MediaStreamTrack {
      return raw as unknown as MediaStreamTrack;
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        stopSafely(raw);
      } finally {
        notify();
      }
    },
    setEnabled: (enabled: boolean) => {
      raw.enabled = enabled;
      notify();
    },
    onChange: (listener: () => void) => {
      listeners = [...listeners, listener];
      for (const event of TRACK_EVENTS) raw.addEventListener(event, notify);
      return () => {
        listeners = listeners.filter((item) => item !== listener);
        for (const event of TRACK_EVENTS) raw.removeEventListener(event, notify);
      };
    },
  };
}

function defaultDeps(): AndroidCaptureDeps {
  return {
    requestMicrophonePermission: async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PermissionsAndroid } = require("react-native") as typeof import("react-native");
      return PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    },
    getUserMedia: async (constraints) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { mediaDevices } = require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");
      return (await mediaDevices.getUserMedia(constraints)) as unknown as MediaStreamLike;
    },
  };
}

/**
 * Development-only JavaScript `CaptureBridge` for Android (D-272).
 *
 * Uses `PermissionsAndroid` for `RECORD_AUDIO` and `mediaDevices.getUserMedia({ audio: true, video: false })`. On
 * Android, `getUserMedia` creates a source and track without opening the microphone (`GetUserMediaImpl.java:123-160,
 * 238-279`); publishing the track opens the microphone. Never requests video, never calls `setMicrophoneEnabled`, and
 * never calls `createLocalAudioTrack`.
 */
export function createAndroidCapture(deps: AndroidCaptureDeps = defaultDeps()): CaptureBridge {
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
      try {
        stream = await deps.getUserMedia({ audio: true, video: false });
      } catch {
        return null; // never log track id or library error text
      }
      const tracks = stream.getTracks();
      if (signal.aborted || tracks.length !== 1 || tracks.some((track) => track.kind !== "audio")) {
        stopAll(tracks);
        return null;
      }
      return wrapTrack(tracks[0] as MediaStreamTrackLike);
    },
  };
}
