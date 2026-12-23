/* eslint-disable */
// What a second run of nativeBridges.ts (Fast Refresh) does in a normal "development" build while a call is on.
// The phone: one native session, shared by both copies of the module.
let mockActive = false;
const mockCalls: string[] = [];
jest.mock("@livekit/react-native", () => ({
  AudioSession: {
    configureAudio: async () => undefined,
    startAudioSession: async () => {
      mockCalls.push("start");
      mockActive = true;
    },
    stopAudioSession: async () => {
      mockCalls.push("stop");
      mockActive = false;
    },
    getAudioOutputs: async () => (mockActive ? ["earpiece"] : []),
    selectAudioOutput: async () => undefined,
  },
}));
const load = () => {
  jest.resetModules();
  Object.defineProperty(require("react-native").Platform, "OS", { configurable: true, value: "android" });
  return require("../src/calls/nativeBridges") as typeof import("../src/calls/nativeBridges");
};

test("after a second run of the module there are two queues over one phone session", async () => {
  process.env.EXPO_PUBLIC_APP_ENV = "development";
  const one = load().createAndroidDevNative({} as never).audio;
  const a = one.open({ sessionId: "S", callId: "A", gen: 1 });
  const startA = await one.start(a);
  const two = load().createAndroidDevNative({} as never).audio;
  const b = two.open({ sessionId: "S", callId: "B", gen: 1 });
  const startB = await two.start(b);
  const stopA = await one.stop(a);
  process.stdout.write([JSON.stringify({ sameQueue: one === two, startA, startB, stopA, phoneSessionOnWhileBThinksItIs: mockActive, mockCalls })].join(" ") + "\n");
  delete process.env.EXPO_PUBLIC_APP_ENV;
});
