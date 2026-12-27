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

import * as audioBridgeModule from "../src/calls/androidAudioBridge";
import * as captureModule from "../src/calls/androidCapture";

const parts = {
  guard: { isInstalled: () => true, protect: () => undefined },
  sdk: { setLogLevel: () => undefined },
  createRoom: () => ({}) as never,
};

function setBuildEnv(env: string | undefined, platform: string, dev: boolean): void {
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
  if (env === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = env;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require("react-native") as typeof import("react-native");
  Object.defineProperty(Platform, "OS", { configurable: true, value: platform });
}

function snapshotEnv() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require("react-native") as typeof import("react-native");
  return { dev: __DEV__, env: process.env.EXPO_PUBLIC_APP_ENV, os: Platform.OS };
}

function loadFresh(env: string | undefined, platform: string, dev: boolean) {
  jest.resetModules();
  setBuildEnv(env, platform, dev);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PermissionsAndroid } = require("react-native") as typeof import("react-native");
  jest.spyOn(PermissionsAndroid, "request").mockImplementation(async () => {
    mockTouched.push("permission");
    return "granted";
  });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../src/calls/nativeBridges") as typeof import("../src/calls/nativeBridges");
}

async function withBuildEnvAsync<T>(env: string | undefined, platform: string, dev: boolean, run: () => Promise<T>): Promise<T> {
  const before = snapshotEnv();
  setBuildEnv(env, platform, dev);
  try {
    return await run();
  } finally {
    setBuildEnv(before.env, before.os, before.dev);
  }
}

beforeEach(() => {
  mockTouched.length = 0;
  mockOutputs = ["earpiece", "speaker"];
});
afterEach(() => jest.restoreAllMocks());

describe("createAndroidDevNative (single zero-arg gate, F-T-039-462 / 541 / 521)", () => {
  test("real bindings are not exported from androidAudioBridge or androidCapture", async () => {
    expect("getAndroidAudioQueue" in audioBridgeModule).toBe(false);
    expect(captureModule.createAndroidCapture.length).toBe(1);
    const missing = (captureModule.createAndroidCapture as unknown as () => ReturnType<typeof captureModule.createAndroidCapture>)();
    await expect(missing.requestPermission()).resolves.toBe("denied");
    await expect(missing.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
    expect(mockTouched).toEqual([]);
  });

  test.each(["development", "test"] as const)("returns the shared process-wide audio queue for %s on Android", (env) => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh(env, "android", true);
      const first = mod.createAndroidDevNative(parts);
      const second = mod.createAndroidDevNative(parts);
      expect(first.audio).toBe(second.audio);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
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
  ])("env=%s platform=%s __DEV__=%s returns unavailable parts, distinct queues, and touches zero mocks", async (env, platform, dev) => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh(env, platform, dev);
      const first = mod.createAndroidDevNative(parts);
      const second = mod.createAndroidDevNative(parts);
      // F-T-039-544 / 522: a refused caller must never get the shared real audio queue.
      expect(first.audio).not.toBe(second.audio);
      const permission = await first.capture.requestPermission();
      const track = await first.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
      const lease = first.audio.open({ sessionId: "S", callId: "C", gen: 1 });
      const started = (await first.audio.start(lease)).status;
      expect({ permission, track: track !== null, started }).toEqual({
        permission: "denied",
        track: false,
        started: "failed",
      });
      expect(mockTouched).toEqual([]);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
  });

  // F-T-039-544 / 522: explicit identity check against the allowed queue on the same module instance.
  test.each<[string, boolean]>([
    ["ios", true],
    ["android", false],
  ])("same module instance refuses platform=%s __DEV__=%s with a different queue than allowed", (platform, dev) => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh("development", "android", true);
      const shared = mod.createAndroidDevNative(parts).audio;
      setBuildEnv("development", platform, dev);
      expect(mod.createAndroidDevNative(parts).audio).not.toBe(shared);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
  });

  test("control: development on Android gets the real parts and reaches the mocks", async () => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh("development", "android", true);
      const native = mod.createAndroidDevNative(parts);
      const permission = await native.capture.requestPermission();
      const track = await native.capture.acquire({ leaseId: 1, signal: new AbortController().signal });
      const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
      const started = (await native.audio.start(lease)).status;
      if (started === "done") await native.audio.stop(lease);
      expect({ permission, track: track !== null, started }).toEqual({
        permission: "granted",
        track: true,
        started: "done",
      });
      expect(mockTouched.slice(0, 4)).toEqual(["permission", "getUserMedia", "configure", "start"]);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
  });

  // F-T-039-541 / 521: missing at module load, set afterwards -> still closed.
  test("F-T-039-541 / 521: setting EXPO_PUBLIC_APP_ENV after module load opens nothing", async () => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh(undefined, "android", true);
      process.env.EXPO_PUBLIC_APP_ENV = "development";
      const native = mod.createAndroidDevNative(parts);
      await expect(native.capture.requestPermission()).resolves.toBe("denied");
      await expect(native.capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
      const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
      await expect(native.audio.start(lease)).resolves.toEqual({ status: "failed" });
      expect(mockTouched).toEqual([]);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
  });

  // F-T-039-543 / 522: keep the overridden environment active until all awaits finish.
  test("second line of defence: previously acquired dev handles refuse native loads once the gate turns false", async () => {
    const before = snapshotEnv();
    try {
      const mod = loadFresh("development", "android", true);
      const native = mod.createAndroidDevNative(parts);
      mockTouched.length = 0;

      await withBuildEnvAsync("production", "android", false, async () => {
        await expect(native.capture.requestPermission()).resolves.toBe("denied");
        await expect(native.capture.acquire({ leaseId: 1, signal: new AbortController().signal })).resolves.toBeNull();
        const lease = native.audio.open({ sessionId: "S", callId: "C", gen: 1 });
        await expect(native.audio.start(lease)).resolves.toEqual({ status: "failed" });
      });
      expect(mockTouched).toEqual([]);
    } finally {
      setBuildEnv(before.env, before.os, before.dev);
    }
  });
});
