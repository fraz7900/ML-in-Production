/**
 * @jest-environment node
 *
 * Copy into apps/mobile/__tests__ and run Jest --runInBand --runTestsByPath __tests__/pr194AstraR1.test.ts
 */
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};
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

test("F-T-039-101 remote unmute cannot send a native enable while user mute is in effect", async () => {
  const { h, publication, pub, wrapper } = await published("muted101");
  await publication.setMuted(true);
  const start = h.native.calls.length;
  const { engine } = h.room as unknown as { engine: { emit(event: string, sid: string, muted: boolean): boolean } };
  expect(engine.emit("remoteMute", pub.trackSid, false)).toBe(true);
  await settle();
  const effects = h.native.calls.slice(start);
  expect(publication.muted).toBe(true);
  await wrapper.disconnect();
  expect(effects).not.toContain("enabled:muted101:true");
});

test.each(["local", "server"])("F-T-039-102 discard a stats reply across %s unpublish", async (source) => {
  const { h, publication, pub, wrapper } = await published("stats102");
  h.setStats(entries());
  expect(await wrapper.readPublishTransport()).toEqual({ transport: "tcp", remotePort: 17881 });
  const result = wrapper.readPublishTransport();
  if (source === "local") await wrapper.unpublish(publication);
  else h.room.localParticipant.handleLocalTrackUnpublished({ trackSid: pub.trackSid });
  expect(h.room.localParticipant.trackPublications.size).toBe(0);
  expect(wrapper.connected).toBe(true);
  const late = await result;
  await wrapper.disconnect();
  expect(late).toBeNull();
});

test("F-T-039-105 server removes the acknowledged track while negotiation is pending", async () => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("early105");
  const gate = h.hold("negotiate");
  const result = wrapper.publishAudio(track).catch(() => null);
  await settle();
  expect(h.reached("addTrack")).toBe(1);
  expect(h.reached("negotiate")).toBe(1);
  expect(h.room.localParticipant.trackPublications.size).toBe(0);
  // The harness assigned TR_1 in addTrack before it reached negotiate.
  const { engine } = h.room as unknown as { engine: { emit(event: string, response: {trackSid: string}): boolean } };
  expect(engine.emit("localTrackUnpublished", { trackSid: "TR_1" })).toBe(true);
  gate.resolve();
  const publication = await result;
  const observed = { live: track.live, enabled: track.enabled, muted: publication?.sdkTrackMuted ?? true };
  await wrapper.disconnect();
  expect(observed).toMatchObject({ live: false, muted: true });
});

test("F-T-039-106 SDK registration timeout must not remove a live track before the app can stop it", async () => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("timeout106");
  const { engine, localParticipant } = h.room as unknown as {
    engine: {addTrack: () => Promise<unknown>};
    localParticipant: { setEnabledPublishCodecs(codecs: {mime: string}[]): void };
  };
  localParticipant.setEnabledPublishCodecs([{ mime: "video/VP8" }]);
  // Restore RTCEngine.addTrack so the real 10 s timeout drives rejection. No signal reply.
  engine.addTrack = Object.getPrototypeOf(engine).addTrack;
  jest.useFakeTimers({doNotFake: ["setImmediate"]});
  try {
    const result = wrapper.publishAudio(track).catch(() => null);
    await settle();
    expect(h.reached("negotiate")).toBe(1);
    const cleanup = h.hold("negotiate");
    await jest.advanceTimersByTimeAsync(10001);
    await settle();
    const removed = h.log.indexOf("engine:removeTrack");
    const stopped = h.log.indexOf("track:stop:timeout106");
    const state = { live: track.live, closed: h.closed() };
    cleanup.resolve();
    expect(await result).toBeNull();
    await settle();
    expect(h.closed()).toBe(true);
    expect({ ...state, safeOrder: removed === -1 || (stopped >= 0 && stopped < removed) })
      .toEqual({ live: false, closed: true, safeOrder: true });
  } finally {
    jest.useRealTimers();
    await wrapper.disconnect();
  }
});

