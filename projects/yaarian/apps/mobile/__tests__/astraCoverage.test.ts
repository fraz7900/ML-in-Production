/** @jest-environment node */
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { loadSdk } from "../test-support/sdkRoomHarness";
const sdk = loadSdk();

test("a disconnect between getStats and delivery invalidates the report", async () => {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room);
  await room.publishAudio(h.captureTrack("fresh"));
  h.setStats([
    ["T", { type: "transport", selectedCandidatePairId: "P" }],
    ["P", { type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R", state: "succeeded" }],
    ["L", { type: "local-candidate", candidateType: "host" }],
    ["R", { type: "remote-candidate", protocol: "tcp", port: 17881 }],
  ]);
  expect(await room.readPublishTransport()).toEqual({ transport: "tcp", remotePort: 17881 });
  const result = room.readPublishTransport();
  await room.disconnect();
  expect(await result).toBeNull();
});

test("conflicting selected transport ids are ambiguous", async () => {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room);
  await room.publishAudio(h.captureTrack("ambiguous"));
  h.setStats([
    ["T", { type: "transport", selectedCandidatePairId: "P" }],
    ["T2", { type: "transport", selectedCandidatePairId: "P2" }],
    ["P", { type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R", state: "succeeded" }],
    ["L", { type: "local-candidate", candidateType: "host" }],
    ["R", { type: "remote-candidate", protocol: "tcp", port: 17881 }],
  ]);
  expect(await room.readPublishTransport()).toBeNull();
  await room.disconnect();
});

test.each(["ended", "upstreamResumed", "localTrackPublished"])("notify on isolated %s", async (event) => {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room);
  const publication = await room.publishAudio(h.captureTrack(event));
  const [pub] = h.room.localParticipant.trackPublications.values();
  const notify = jest.fn();
  const off = publication.onChange(notify);
  const emitter = event === "localTrackPublished" ? h.room : pub.track;
  // Isolate subscription from SDK side effects, such as mute on ended.
  const source = emitter as unknown as {listeners(name:string): (()=>void)[]};
  const listeners = source.listeners(event);
  off();
  const remaining = source.listeners(event);
  listeners.filter((fn) => !remaining.includes(fn)).forEach((fn) => fn());
  expect(notify).toHaveBeenCalledTimes(1);
  await room.disconnect();
});
