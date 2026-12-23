/**
 * @jest-environment node
 *
 * Opus round-2 probes for PR #201 (head fbc48aad), capture stop, with the REAL MediaStreamTrack class of the library.
 * Copy to `apps/mobile/__tests__/`. Both "F-T-039-482" tests are RED on that head, the others GREEN.
 */
const nativeCalls: string[] = [];
let failOnce: "enabled" | "release" | null = null;
const native = (name: "enabled" | "release") => () => {
  if (failOnce === name) {
    failOnce = null;
    throw new Error("bridge");
  }
  nativeCalls.push(name);
};
jest.mock("react-native", () => ({
  NativeModules: {
    LKRNWebRTCModule: {
      mediaStreamTrackSetEnabled: () => native("enabled")(),
      mediaStreamTrackRelease: () => native("release")(),
      addListener: () => undefined,
      removeListeners: () => undefined,
    },
  },
  NativeEventEmitter: class {
    addListener() {
      return { remove: () => undefined };
    }
  },
  Platform: { OS: "android" },
}));

import MediaStreamTrack from "@livekit/react-native-webrtc/lib/commonjs/MediaStreamTrack";

import { createAndroidCapture, type MediaStreamTrackLike } from "../src/calls/androidCapture";

let n = 0;
async function acquire() {
  const raw = new MediaStreamTrack({ id: `t${(n += 1)}`, kind: "audio", remote: false, constraints: {}, enabled: true, settings: {}, peerConnectionId: -1, readyState: "live" });
  const capture = createAndroidCapture({
    requestMicrophonePermission: async () => "granted",
    getUserMedia: async () => ({ getTracks: () => [raw as unknown as MediaStreamTrackLike] }),
  });
  const track = (await capture.acquire({ leaseId: 1, signal: new AbortController().signal }))!;
  const heard: boolean[] = [];
  track.onChange(() => void heard.push(track.live));
  return { raw, track, heard };
}
beforeEach(() => {
  nativeCalls.length = 0;
  failOnce = null;
});

test("two stops: released once, told once, off", async () => {
  const { track, heard } = await acquire();
  track.stop();
  track.stop();
  expect(nativeCalls).toEqual(["enabled", "release"]);
  expect(heard).toEqual([false]);
  expect(track.live).toBe(false);
});

test("native 'disable' throws once: the second stop releases the track", async () => {
  const { track } = await acquire();
  failOnce = "enabled";
  track.stop();
  expect(track.live).toBe(true);
  track.stop();
  expect(track.live).toBe(false);
  expect(nativeCalls).toEqual(["release"]);
});

test("native 'release' throws once: the track is ended and disabled", async () => {
  const { track, raw } = await acquire();
  failOnce = "release";
  track.stop();
  track.stop();
  expect(track.live).toBe(false);
  expect(raw.enabled).toBe(false);
  console.info("after a failed release, native calls:", nativeCalls.join(",")); // the release is not tried again
});

test("F-T-039-482 a listener that was told about a failed stop is told when the track really ends", async () => {
  const { track, heard } = await acquire();
  failOnce = "enabled";
  track.stop();
  track.stop();
  expect(heard.at(-1)).toBe(false);
});

test("F-T-039-482 a raw track ended by someone else (no event) then stop: the listener is told once, as before this fix", async () => {
  const { raw, track, heard } = await acquire();
  raw.stop();
  track.stop();
  track.stop();
  expect(heard).toEqual([false]);
});
