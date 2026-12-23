// F-T-039-462: every exported function of the three files, called in every refused situation, reaches no native call.
const mockTouched: string[] = [];
let mockOutputs: string[] = [];
jest.mock("@livekit/react-native", () => ({
  AudioSession: {
    configureAudio: async () => void mockTouched.push("configure"),
    startAudioSession: async () => {
      mockTouched.push("start");
      mockOutputs = ["earpiece"];
    },
    stopAudioSession: async () => {
      mockTouched.push("stop");
      mockOutputs = [];
    },
    getAudioOutputs: async () => {
      mockTouched.push("read");
      return mockOutputs;
    },
    selectAudioOutput: async () => void mockTouched.push("route"),
  },
}));
jest.mock("@livekit/react-native-webrtc", () => ({
  mediaDevices: {
    getUserMedia: async () => {
      mockTouched.push("getUserMedia");
      return {
        getTracks: () => [
          { id: "t", kind: "audio", readyState: "live", enabled: true, muted: false, stop() {}, addEventListener() {}, removeEventListener() {} },
        ],
      };
    },
  },
}));

import { PermissionsAndroid, Platform } from "react-native";

import * as audio from "../src/calls/androidAudioBridge";
import * as capture from "../src/calls/androidCapture";
import * as bridges from "../src/calls/nativeBridges";

const parts = { guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never };
const g = globalThis as unknown as { __DEV__: boolean };

function set(env: string | undefined, os: string, dev: boolean): void {
  g.__DEV__ = dev;
  if (env === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
  else process.env.EXPO_PUBLIC_APP_ENV = env;
  Object.defineProperty(Platform, "OS", { configurable: true, value: os });
}

const original = { dev: g.__DEV__, env: process.env.EXPO_PUBLIC_APP_ENV, os: Platform.OS };
beforeEach(() => {
  mockTouched.length = 0;
  mockOutputs = [];
  jest.spyOn(PermissionsAndroid, "request").mockImplementation(async () => {
    mockTouched.push("permission");
    return "granted";
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  set(original.env, original.os, original.dev);
});

/** Uses anything a function gave back in every way the app could. */
async function exercise(value: unknown): Promise<void> {
  if (typeof value !== "object" || value === null) return;
  const v = value as Record<string, any>;
  const tries: (() => unknown)[] = [
    () => v.requestPermission?.(),
    () => v.acquire?.({ leaseId: 1, signal: new AbortController().signal }),
    () => (typeof v.open === "function" ? undefined : v.start?.({ earpieceFirst: true })),
    () => (typeof v.open === "function" ? undefined : v.stop?.()),
    () => (typeof v.open === "function" ? undefined : v.setRoute?.("speaker")),
    async () => {
      if (typeof v.open !== "function") return;
      const lease = v.open({ sessionId: "s", callId: "c", gen: 1 });
      await v.start(lease);
      await v.setRoute(lease, "speaker");
      await v.stop(lease);
    },
  ];
  for (const run of tries) {
    try {
      await run();
    } catch {
      // a refusal by exception is a refusal
    }
  }
  if ("audio" in v) await exercise(v.audio);
  if ("capture" in v) await exercise(v.capture);
}

const REFUSED: [string | undefined, string, boolean][] = [];
for (const env of ["development", "test", "staging", "production", undefined, "", "Development", "development ", "unknown"]) {
  for (const os of ["android", "ios", "web"]) {
    for (const dev of [true, false]) {
      if (!(dev && os === "android" && (env === "development" || env === "test"))) REFUSED.push([env, os, dev]);
    }
  }
}

test.each(REFUSED)("env=%p os=%s __DEV__=%s: no export reaches the phone", async (env, os, dev) => {
  set(env, os, dev);
  let called = 0;
  for (const module of [bridges, audio, capture] as Record<string, unknown>[]) {
    for (const exported of Object.values(module)) {
      if (typeof exported !== "function") continue;
      for (const args of [[], [undefined], [{}], [parts], [parts, { environment: "development", platform: "android" }]]) {
        called += 1;
        try {
          await exercise((exported as (...a: unknown[]) => unknown)(...args));
        } catch {
          // refused
        }
      }
    }
  }
  expect(called).toBe(20);
  expect(mockTouched).toEqual([]);
});

test("control: the same exercise in a development build on Android does reach every native call", async () => {
  set("development", "android", true);
  await exercise(bridges.createAndroidDevNative(parts));
  expect([...new Set(mockTouched)].filter((x) => x !== "read").sort()).toEqual(["configure", "getUserMedia", "permission", "route", "start", "stop"]);
});

test("every single native call of an old handle asks the gate again", async () => {
  set("development", "android", true);
  const native = bridges.createAndroidDevNative(parts);
  const lease = native.audio.open({ sessionId: "s", callId: "c", gen: 1 });
  expect((await native.audio.start(lease)).status).toBe("done");
  mockTouched.length = 0;
  set("production", "android", true);
  await exercise(native.capture);
  await native.audio.setRoute(lease, "speaker");
  const stopped = (await native.audio.stop(lease)).status;
  expect(mockTouched).toEqual([]);
  // What this costs: a session that runs when the gate closes cannot be stopped through the handle. Real builds cannot get here.
  expect(stopped).toBe("failed");
  set("development", "android", true);
  expect((await native.audio.stop(lease)).status).toBe("done");
});
