/**
 * Opus round-1 probe for PR #201 (head 4e493272), F-T-039-445. Copy to `apps/mobile/__tests__/`.
 * GREEN on that head and RED when any one condition of the gate in `nativeBridges.ts` is removed. The PR's own
 * `nativeBridges.test.ts` stays green for all of those mutants, because under jest the real Android parts also answer
 * "denied", null and "failed" (there is no native module). Here the native layer would say yes, so only the gate can refuse.
 */
const mockTouched: string[] = [];
jest.mock("@livekit/react-native", () => ({
  AudioSession: {
    configureAudio: async () => void mockTouched.push("configure"),
    startAudioSession: async () => void mockTouched.push("start"),
    stopAudioSession: async () => void mockTouched.push("stop"),
    getAudioOutputs: async () => ["earpiece", "speaker"],
    selectAudioOutput: async () => undefined,
  },
}));
jest.mock("@livekit/react-native-webrtc", () => ({
  mediaDevices: {
    getUserMedia: async () => {
      mockTouched.push("getUserMedia");
      return {
        getTracks: () => [
          { id: "t", kind: "audio", readyState: "live", enabled: true, muted: false, stop: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined },
        ],
      };
    },
  },
}));

import { PermissionsAndroid } from "react-native";

import { getAndroidAudioQueue } from "../src/calls/androidAudioBridge";
import { createAndroidDevNative } from "../src/calls/nativeBridges";
import type { AppEnvironment } from "../src/config";

const parts = { guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never };
const request = () => ({ leaseId: 1, signal: new AbortController().signal });

beforeEach(() => {
  mockTouched.length = 0;
  jest.spyOn(PermissionsAndroid, "request").mockImplementation(async () => {
    mockTouched.push("permission");
    return "granted";
  });
});
afterEach(() => jest.restoreAllMocks());

async function use(environment: AppEnvironment | null, platform: string, dev = true) {
  const g = globalThis as unknown as { __DEV__: boolean };
  const before = g.__DEV__;
  g.__DEV__ = dev;
  try {
    const native = createAndroidDevNative(parts, { environment, platform });
    const shared = native.audio === getAndroidAudioQueue();
    const permission = await native.capture.requestPermission();
    const track = await native.capture.acquire(request());
    const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
    const started = (await native.audio.start(lease)).status;
    if (shared) await Promise.race([native.audio.stop(lease), Promise.resolve()]);
    return { shared, permission, track: track !== null, started };
  } finally {
    g.__DEV__ = before;
  }
}

test.each<[AppEnvironment | null, string, boolean]>([
  ["staging", "android", true],
  ["production", "android", true],
  [null, "android", true],
  ["development", "ios", true],
  ["test", "ios", true],
  ["development", "android", false],
  ["test", "android", false],
])("environment=%s platform=%s __DEV__=%s never touches a native part", async (environment, platform, dev) => {
  expect(await use(environment, platform, dev)).toEqual({ shared: false, permission: "denied", track: false, started: "failed" });
  expect(mockTouched).toEqual([]);
});

test("control: development on Android does get the real parts", async () => {
  expect(await use("development", "android")).toEqual({ shared: true, permission: "granted", track: true, started: "done" });
  expect(mockTouched.slice(0, 4)).toEqual(["permission", "getUserMedia", "configure", "start"]);
});
