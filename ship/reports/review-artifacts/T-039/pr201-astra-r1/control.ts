import { allowsLoopback, type AppEnvironment } from "../../projects/yaarian/apps/mobile/src/config";
import { getAndroidAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge";
import { createAndroidCapture } from "../../projects/yaarian/apps/mobile/src/calls/androidCapture";
import { createAudioQueue, type AudioBridge, type AudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import type { ConnectDeps } from "../../projects/yaarian/apps/mobile/src/calls/liveKitSignaling";
import type { CaptureBridge, MediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/mediaTypes";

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

export interface AndroidDevNativeEnv {
  environment: AppEnvironment | null;
  platform: string;
}

/**
 * Gives the JS Android development bridges ONLY when `__DEV__` is true, the environment allows loopback (development
 * or test), and the platform is Android. Every other case gets `createUnavailableNative`. `__DEV__` is read here and
 * never passed in, so no caller argument can override a release build.
 */
export function createAndroidDevNative(
  parts: Pick<NativeCallDeps, "guard" | "sdk" | "createRoom">,
  env: AndroidDevNativeEnv,
): NativeCallDeps {
  if (__DEV__ === true && env.environment !== null && allowsLoopback(env.environment) && env.platform === "android") {
    return { ...parts, audio: getAndroidAudioQueue(), capture: createAndroidCapture() };
  }
  return createUnavailableNative(parts);
}
