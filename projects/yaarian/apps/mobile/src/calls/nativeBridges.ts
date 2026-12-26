import { allowsLoopback, resolveAppEnvironment } from "../config";
import { createAndroidAudioBridge, type AndroidAudioSession } from "./androidAudioBridge";
import { createAndroidCapture, type AndroidCaptureDeps, type MediaStreamLike } from "./androidCapture";
import { createAudioQueue, type AudioBridge, type AudioQueue } from "./audioQueue";
import type { ConnectDeps } from "./liveKitSignaling";
import type { CaptureBridge, MediaRoom } from "./mediaTypes";

/** Everything the room adapter needs from the native side, supplied as one set. */
export interface NativeCallDeps {
  audio: AudioQueue;
  capture: CaptureBridge;
  createRoom: () => MediaRoom;
  guard: ConnectDeps["guard"];
  sdk: ConnectDeps["sdk"];
}

const UNAVAILABLE = "native_unavailable";

const unavailableAudio: AudioBridge = {
  start: () => Promise.reject(new Error(UNAVAILABLE)),
  stop: () => Promise.reject(new Error(UNAVAILABLE)),
  setRoute: () => Promise.reject(new Error(UNAVAILABLE)),
};

const unavailableCapture: CaptureBridge = {
  requestPermission: () => Promise.resolve("denied"),
  acquire: () => Promise.resolve(null),
};

/**
 * The shipped native stack while `NATIVE_CAPTURE_ENABLED` is false: audio start fails and capture never runs, so a join
 * fails closed (nothing is believed active, no microphone is requested). The flag-on bridge implementations are a
 * device-measurement follow-up (D-004).
 */
export function createUnavailableNative(parts: Pick<NativeCallDeps, "guard" | "sdk" | "createRoom">): NativeCallDeps {
  return { ...parts, audio: createAudioQueue(unavailableAudio), capture: unavailableCapture };
}

function readPlatformOs(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require("react-native") as typeof import("react-native");
  return Platform.OS;
}

/**
 * Read once when this module loads (written literally so Expo inlines it in production bundles). In development bundles
 * Expo reads environment variables at run time, so capturing it once keeps a bundle built without the variable closed
 * even if the variable is set later (F-T-039-541, F-T-039-521).
 */
const BUILD_APP_ENV = process.env.EXPO_PUBLIC_APP_ENV;

/**
 * Single gate for the development-only JS Android bridges (D-272, F-T-039-462). Reads `__DEV__`, `Platform.OS`, and
 * `BUILD_APP_ENV` itself; takes no parameter that could override any of them. A missing or unknown environment refuses.
 */
function androidDevBridgesAllowed(): boolean {
  if (__DEV__ !== true) return false;
  if (!BUILD_APP_ENV) return false;
  const environment = resolveAppEnvironment(BUILD_APP_ENV, __DEV__);
  if (environment === null || !allowsLoopback(environment)) return false;
  return readPlatformOs() === "android";
}

/** Second line of defence: every native module load asks the same gate again and refuses if it is closed. */
function loadGated<T>(load: () => T): T {
  if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);
  return load();
}

const gatedAudioSession: AndroidAudioSession = {
  configureAudio: (config) =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loadGated(() => (require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession).configureAudio(config),
  startAudioSession: () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loadGated(() => (require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession).startAudioSession(),
  stopAudioSession: () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loadGated(() => (require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession).stopAudioSession(),
  getAudioOutputs: () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loadGated(() => (require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession).getAudioOutputs(),
  selectAudioOutput: (deviceId) =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loadGated(() => (require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession).selectAudioOutput(deviceId),
};

const gatedCaptureDeps: AndroidCaptureDeps = {
  requestMicrophonePermission: async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PermissionsAndroid } = loadGated(() => require("react-native") as typeof import("react-native"));
    return PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  },
  getUserMedia: async (constraints) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mediaDevices } = loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"));
    return (await mediaDevices.getUserMedia(constraints)) as unknown as MediaStreamLike;
  },
};

let sharedAndroidAudioQueue: AudioQueue | null = null;

function devAudioQueue(): AudioQueue {
  if (sharedAndroidAudioQueue === null) {
    sharedAndroidAudioQueue = createAudioQueue(createAndroidAudioBridge({ session: gatedAudioSession }));
  }
  return sharedAndroidAudioQueue;
}

/**
 * Gives the JS Android development bridges ONLY when `androidDevBridgesAllowed()` holds (`__DEV__`, `Platform.OS` is
 * Android, and the build's `EXPO_PUBLIC_APP_ENV` is explicitly development or test). Every other case gets
 * `createUnavailableNative` and loads nothing from the native libraries.
 */
export function createAndroidDevNative(parts: Pick<NativeCallDeps, "guard" | "sdk" | "createRoom">): NativeCallDeps {
  if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);
  return { ...parts, audio: devAudioQueue(), capture: createAndroidCapture(gatedCaptureDeps) };
}
