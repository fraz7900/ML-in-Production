/**
 * @jest-environment node
 *
 * Copy into apps/mobile/__tests__ and run Jest --runInBand --runTestsByPath __tests__/astraOwnership.test.ts
 */
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { readSelectedTransport } from "../src/calls/liveKitStats";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
const entries = (candidateType = "host") => [
  ["T", { type: "transport", selectedCandidatePairId: "P" }],
  ["P", { type: "candidate-pair", localCandidateId: "L", remoteCandidateId: "R", state: "succeeded" }],
  ["L", { type: "local-candidate", candidateType, protocol: "tcp" }],
  ["R", { type: "remote-candidate", protocol: "tcp", port: 17881 }],
] as [string, object][];
async function published(id: string) {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack(id);
  const publication = await wrapper.publishAudio(track);
  const [pub] = h.room.localParticipant.trackPublications.values();
  if (!pub) throw new Error("no publication");
  return { h, wrapper, track, publication, pub };
}

test.each(["", "unknown", "RELAY"])("F-T-039-103 unknown local candidate type %j", (candidateType) => {
  expect(readSelectedTransport(new Map(entries(candidateType)))).toBeNull();
});

test("F-T-039-104 refuse a second publish of the same raw track before reaching the engine", async () => {
  const { h, wrapper, track } = await published("dup104");
  await wrapper.publishAudio(track).catch(() => undefined);
  const attempts = h.reached("addTrack");
  await wrapper.disconnect();
  expect(attempts).toBe(1);
});

test("F-T-039-104 the same capture cannot be sent to another room while owned", async () => {
  const a = await published("cross104");
  const h = sdk.harness();
  const second = createSdkMediaRoom(h.room);
  await second.publishAudio(a.track).catch(() => undefined);
  const attempts = h.reached("addTrack");
  await second.disconnect();
  await a.wrapper.disconnect();
  expect(attempts).toBe(0);
});
