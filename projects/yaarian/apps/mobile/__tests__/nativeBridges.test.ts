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

import { PermissionsAndroid, Platform } from "react-native";

import * as audioBridgeModule from "../src/calls/androidAudioBridge";
import * as captureModule from "../src/calls/androidCapture";
import { createAndroidDevNative } from "../src/calls/nativeBridges";

const parts = {
  guard: { isInstalled: () => true, protect: () => undefined },
  sdk: { setLogLevel: () => undefined },
  createRoom: () => ({}) as never,
};

function withBuildEnv<T>(env: string | undefined, platform: string, dev: boolean, run: () => T): T {
  const g = globalThis as unknown as { __DEV__: boolean };
  const prevDev = g.__DEV__;
  const prevEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const prevOs = Platform.OS;
  g.__DEV__ = dev;
  if (env === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = env;
  Object.defineProperty(Platform, "OS", { configurable: true, value: platform });
  try {
    return run();
  } finally {
    g.__DEV__ = prevDev;
    if (prevEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = prevEnv;
    Object.defineProperty(Platform, "OS", { configurable: true, value: prevOs });
  }
}

async function useNative(env: string | undefined, platform: string, dev: boolean) {
  const g = globalThis as unknown as { __DEV__: boolean };
  const prevDev = g.__DEV__;
  const prevEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const prevOs = Platform.OS;
  g.__DEV__ = dev;
  if (env === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = env;
  Object.defineProperty(Platform, "OS", { configurable: true, value: platform });
  try {
    const native = createAndroidDevNative(parts);
    const permission = await native.capture.requestPermission();
    const track = await native.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
    const started = (await native.audio.start(lease)).status;
    if (started === "done") await native.audio.stop(lease);
    return { audio: native.audio, permission, track: track !== null, started };
  } finally {
    g.__DEV__ = prevDev;
    if (prevEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = prevEnv;
    Object.defineProperty(Platform, "OS", { configurable: true, value: prevOs });
  }
}

beforeEach(() => {
  mockTouched.length = 0;
  mockOutputs = ["earpiece", "speaker"];
  jest.spyOn(PermissionsAndroid, "request").mockImplementation(async () => {
    mockTouched.push("permission");
    return "granted";
  });
});
afterEach(() => jest.restoreAllMocks());

describe("createAndroidDevNative (single zero-arg gate, F-T-039-462)", () => {
  test("real bindings are not exported from androidAudioBridge or androidCapture", async () => {
    expect("getAndroidAudioQueue" in audioBridgeModule).toBe(false);
    expect(captureModule.createAndroidCapture.length).toBe(1);
    const missing = (captureModule.createAndroidCapture as unknown as () => ReturnType<typeof captureModule.createAndroidCapture>)();
    await expect(missing.requestPermission()).resolves.toBe("denied");
    await expect(missing.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
    expect(mockTouched).toEqual([]);
  });

  test("returns the shared process-wide audio queue for development and test on Android", () => {
    const first = withBuildEnv("development", "android", true, () => createAndroidDevNative(parts));
    const second = withBuildEnv("test", "android", true, () => createAndroidDevNative(parts));
    expect(first.audio).toBe(second.audio);
  });

  test.each<[string | undefined, string, boolean]>([
    ["staging", "android", true],
    ["production", "android", true],
    ["", "android", true],
    [undefined, "android", true],
    ["unknown", "android", true],
    ["development", "ios", true],
    ["test", "ios", true],
    ["development", "android", false],
    ["test", "android", false],
  ])("env=%s platform=%s __DEV__=%s returns unavailable parts and touches zero mocks", async (env, platform, dev) => {
    const result = await useNative(env, platform, dev);
    expect({ permission: result.permission, track: result.track, started: result.started }).toEqual({
      permission: "denied",
      track: false,
      started: "failed",
    });
    expect(mockTouched).toEqual([]);
  });

  test("control: development on Android gets the real parts and reaches the mocks", async () => {
    const result = await useNative("development", "android", true);
    expect({ permission: result.permission, track: result.track, started: result.started }).toEqual({
      permission: "granted",
      track: true,
      started: "done",
    });
    expect(mockTouched.slice(0, 4)).toEqual(["permission", "getUserMedia", "configure", "start"]);
  });

  test("second line of defence: previously acquired dev handles refuse native loads once the gate turns false", async () => {
    const native = withBuildEnv("development", "android", true, () => createAndroidDevNative(parts));
    mockTouched.length = 0;

    await withBuildEnv("production", "android", false, async () => {
      await expect(native.capture.requestPermission()).resolves.toBe("denied");
      await expect(native.capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
      const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
      await expect(native.audio.start(lease)).resolves.toEqual({ status: "failed" });
    });
    expect(mockTouched).toEqual([]);
  });
});
