import { createAndroidDevNative } from "../src/calls/nativeBridges";
import type { AppEnvironment } from "../src/config";

const parts = {
  guard: { isInstalled: () => true, protect: () => undefined },
  sdk: { setLogLevel: () => undefined },
  createRoom: () => ({}) as never,
};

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
});
