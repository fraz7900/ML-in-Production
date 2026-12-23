const mockTouched: string[] = [];
let mockOutputs: string[] = ["earpiece", "speaker"];
jest.mock("@livekit/react-native", () => ({
  AudioSession: {
    configureAudio: async () => void mockTouched.push("configure"),
    startAudioSession: async () => {
      mockTouched.push("start");
      mockOutputs = ["earpiece", "speaker"];
    },
    stopAudioSession: async () => {
      mockTouched.push("stop");
      mockOutputs = [];
    },
    getAudioOutputs: async () => mockOutputs,
    selectAudioOutput: async () => undefined,
  },
}));
jest.mock("@livekit/react-native-webrtc", () => ({
  mediaDevices: {
    getUserMedia: async () => {
      mockTouched.push("getUserMedia");
      return {
        getTracks: () => [
          {
            id: "t",
            kind: "audio",
            readyState: "live",
            enabled: true,
            muted: false,
            stop: () => undefined,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
          },
        ],
      };
    },
  },
}));

import { PermissionsAndroid } from "react-native";

import { getAndroidAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge";
import { createAndroidDevNative } from "./redundantNull";
import type { AppEnvironment } from "../../projects/yaarian/apps/mobile/src/config";

const parts = {
  guard: { isInstalled: () => true, protect: () => undefined },
  sdk: { setLogLevel: () => undefined },
  createRoom: () => ({}) as never,
};

beforeEach(() => {
  mockTouched.length = 0;
  mockOutputs = ["earpiece", "speaker"];
  jest.spyOn(PermissionsAndroid, "request").mockImplementation(async () => {
    mockTouched.push("permission");
    return "granted";
  });
});
afterEach(() => jest.restoreAllMocks());

async function useGate(environment: AppEnvironment | null, platform: string, dev = true) {
  const g = globalThis as unknown as { __DEV__: boolean };
  const previous = g.__DEV__;
  g.__DEV__ = dev;
  try {
    const native = createAndroidDevNative(parts, { environment, platform });
    const shared = native.audio === getAndroidAudioQueue();
    const permission = await native.capture.requestPermission();
    const track = await native.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
    const started = (await native.audio.start(lease)).status;
    if (shared) await native.audio.stop(lease);
    return { shared, permission, track: track !== null, started };
  } finally {
    g.__DEV__ = previous;
  }
}

describe("createAndroidDevNative", () => {
  test("returns the shared process-wide audio queue for two calls in development on Android", () => {
    const first = createAndroidDevNative(parts, { environment: "development", platform: "android" });
    const second = createAndroidDevNative(parts, { environment: "test", platform: "android" });

    expect(first.audio).toBe(second.audio);
  });

  test.each<[AppEnvironment | null, string]>([
    ["staging", "android"],
    ["production", "android"],
    [null, "android"],
    ["development", "ios"],
    ["test", "ios"],
  ])("returns unavailable native for environment=%s platform=%s", async (environment, platform) => {
    const native = createAndroidDevNative(parts, { environment, platform });

    await expect(native.capture.requestPermission()).resolves.toBe("denied");
    await expect(native.capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
    const lease = native.audio.open({ sessionId: "S1", callId: "C1", gen: 1 });
    await expect(native.audio.start(lease)).resolves.toEqual({ status: "failed" });
  });

  test("returns unavailable native when __DEV__ is false even for development on Android", async () => {
    const g = globalThis as unknown as { __DEV__: boolean };
    const previous = g.__DEV__;
    g.__DEV__ = false;
    try {
      const native = createAndroidDevNative(parts, { environment: "development", platform: "android" });
      await expect(native.capture.requestPermission()).resolves.toBe("denied");
      const lease = native.audio.open({ sessionId: "S1", callId: "C1", gen: 1 });
      await expect(native.audio.start(lease)).resolves.toEqual({ status: "failed" });
    } finally {
      g.__DEV__ = previous;
    }
  });

  // F-T-039-445: with a permissive native layer, refused cases must never touch any native mock.
  test.each<[AppEnvironment | null, string, boolean]>([
    ["staging", "android", true],
    ["production", "android", true],
    [null, "android", true],
    ["development", "ios", true],
    ["test", "ios", true],
    ["development", "android", false],
    ["test", "android", false],
  ])("environment=%s platform=%s __DEV__=%s never touches a native part", async (environment, platform, dev) => {
    expect(await useGate(environment, platform, dev)).toEqual({ shared: false, permission: "denied", track: false, started: "failed" });
    expect(mockTouched).toEqual([]);
  });

  test("control: development on Android gets the real parts and reaches the mocks", async () => {
    expect(await useGate("development", "android", true)).toEqual({ shared: true, permission: "granted", track: true, started: "done" });
    expect(mockTouched.slice(0, 4)).toEqual(["permission", "getUserMedia", "configure", "start"]);
  });
});
