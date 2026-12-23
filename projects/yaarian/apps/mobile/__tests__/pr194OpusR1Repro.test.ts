/**
 * @jest-environment node
 *
 * Reproductions for the Opus round-1 review of PR #194 (head 7a2ff544). Copy to `apps/mobile/__tests__/` and run with jest.
 * On that head: 61, 62 and 64 are RED. The two tests of 63 are GREEN
 * on the head; each turns RED for one mutant the PR's own tests do not notice (SDK disconnect before the stop; `connected`
 * hidden by `closed`).
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { readSelectedTransport } from "../src/calls/liveKitStats";
import type { CaptureTrack } from "../src/calls/mediaTypes";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../test-support/mediaFakes";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

test("F-T-039-61 (expected limit until liveKitMedia.ts changes): a mute asked for while the publish is pending returns early before closing the microphone", async () => {
  const h = sdk.harness();
  const track = h.captureTrack("r61");
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "test", // needed once #191 is merged; ignored before
    createRoom: () => createSdkMediaRoom(h.room),
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture: { requestPermission: () => Promise.resolve("granted" as const), acquire: () => Promise.resolve(track) },
    captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  } as Parameters<typeof createLiveKitMedia>[0]);
  const join = await media.join(joinRequest());
  const gate = h.hold("negotiate");
  join.beginCapture();
  await settle();
  expect(h.reached("negotiate")).toBe(1);
  await join.setMuted(true);
  const enabledAfterMute = track.raw.enabled;
  gate.resolve();
  await settle();
  expect(track.raw.enabled).toBe(false); // the mute does apply once the publish finished
  join.release();
  await settle();
  // Expected limit: liveKitMedia.ts (`applyMute`) returns while publication is null, and liveKitMedia.ts is not changed
  // in this pass; the raw track stays enabled until publishTrack resolves and the deferred mute runs (see sdkPublication.ts).
  expect(enabledAfterMute).toBe(true);
});

test("F-T-039-62: a pair whose local candidate is missing says nothing, because it may be a relay", () => {
  const report = new Map<string, object>([
    ["T1", { type: "transport", selectedCandidatePairId: "CP1" }],
    ["CP1", { type: "candidate-pair", state: "succeeded", localCandidateId: "L1", remoteCandidateId: "R1" }],
    ["R1", { type: "remote-candidate", protocol: "tcp", port: 7881 }],
  ]);
  expect(readSelectedTransport(report)).toBeNull();
});

test("F-T-039-63: the wrapper's own disconnect stops the track before it calls the SDK", async () => {
  const h = sdk.harness();
  const track = h.captureTrack("r63");
  const wrapper = createSdkMediaRoom(h.room);
  await wrapper.publishAudio(track);
  await wrapper.disconnect();
  expect(h.log.indexOf("track:stop:r63")).toBeGreaterThanOrEqual(0);
  expect(h.log.indexOf("track:stop:r63")).toBeLessThan(h.log.indexOf("room:disconnect"));
});

test("F-T-039-63: `connected` still says true after a disconnect the SDK did not carry out, so a late connect is closed again", async () => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  h.room.disconnect = () => Promise.reject(new Error("native"));
  await expect(Promise.resolve(wrapper.disconnect())).rejects.toThrow("native");
  expect(wrapper.connected).toBe(true);
});

test("F-T-039-64: a capture track whose raw track is null is refused with the fixed code and stopped", async () => {
  const h = sdk.harness();
  const track = { ...h.captureTrack("r64"), mediaStreamTrack: null } as unknown as CaptureTrack;
  const message = await createSdkMediaRoom(h.room)
    .publishAudio(track)
    .then(
      () => "published",
      (error: Error) => error.message,
    );
  expect([message, h.log.includes("track:stop:r64")]).toEqual(["capture_unavailable", true]);
});
