/** @jest-environment node */
import { NativeModules } from "react-native";
import { loadSdk } from "../test-support/sdkRoomHarness";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";

const sdk = loadSdk();
test.each([true, false])("F-T-039-107/108 RN stream lifetime, immediate revoke = %s", async (immediate) => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("stream");
  const start = h.native.calls.length;
  const mock = NativeModules.LKRNWebRTCModule;
  mock.mediaStreamCreate = () => h.native.calls.push("create");
  mock.mediaStreamAddTrack = (_: string, pc: number, id: string) => h.native.calls.push("add:" + id);
  mock.mediaStreamRemoveTrack = () => h.native.calls.push("remove");
  mock.mediaStreamRelease = () => h.native.calls.push("releaseStream");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  globalThis.MediaStream = require("@livekit/react-native-webrtc/lib/commonjs/MediaStream").default;
  const result = wrapper.publishAudio(track).catch(() => null);
  if (!immediate) expect(await result).not.toBeNull();
  await wrapper.disconnect();
  await result;
  const calls = h.native.calls.slice(start);
  expect(calls).toContain("release:stream");
  if (immediate) expect(calls.slice(calls.indexOf("release:stream"))).not.toContain("add:stream");
  else expect(calls.filter((c) => c === "releaseStream").length).toBe(calls.filter((c) => c === "create").length);
});
