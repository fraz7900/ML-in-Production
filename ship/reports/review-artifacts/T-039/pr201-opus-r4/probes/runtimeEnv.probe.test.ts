// F-T-039-521: a development build made WITHOUT EXPO_PUBLIC_APP_ENV must stay closed when the variable is set later.
// Red at 05a5e06c, green with the value read once when nativeBridges.ts loads.
const mockTouched: string[] = [];
jest.mock("@livekit/react-native-webrtc", () => ({
  mediaDevices: {
    getUserMedia: async () => {
      mockTouched.push("getUserMedia");
      return { getTracks: () => [] };
    },
  },
}));

test("F-T-039-521: setting the variable after the import opens nothing", async () => {
  const before = process.env.EXPO_PUBLIC_APP_ENV;
  delete process.env.EXPO_PUBLIC_APP_ENV;
  jest.resetModules();
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { Platform } = require("react-native");
  Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
  const { createAndroidDevNative } = require("../src/calls/nativeBridges") as typeof import("../src/calls/nativeBridges");
  const parts = { guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never };
  try {
    process.env.EXPO_PUBLIC_APP_ENV = "development";
    await createAndroidDevNative(parts).capture.acquire({ leaseId: 1, signal: new AbortController().signal });
    expect(mockTouched).toEqual([]);
  } finally {
    if (before === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = before;
  }
});
