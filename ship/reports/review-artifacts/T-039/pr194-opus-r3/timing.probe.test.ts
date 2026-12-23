/**
 * @jest-environment node
 *
 * Fresh Opus round-3 probes for PR #194: real default timer at 7.9 s and 8.1 s, and events in separate turns.
 */
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { loadSdk } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const sdk = loadSdk();
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
let n = 0;

async function answerAfter(ms: number, videoCodec: boolean) {
  const h = sdk.harness();
  if (videoCodec) (h.room.localParticipant as unknown as { setEnabledPublishCodecs(c: { mime: string }[]): void }).setEnabledPublishCodecs([{ mime: "video/VP8" }]);
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack(`t${(n += 1)}`);
  const gate = h.hold("addTrack");
  const result = wrapper.publishAudio(track).then(
    () => "kept",
    (error: Error) => error.message,
  );
  await settle();
  await jest.advanceTimersByTimeAsync(ms);
  gate.resolve();
  const outcome = await result;
  await settle();
  await jest.advanceTimersByTimeAsync(20_000);
  await settle();
  return [outcome, track.live, h.closed(), h.room.localParticipant.trackPublications.size];
}

describe("the default timer", () => {
  beforeEach(() => void jest.useFakeTimers({ doNotFake: ["setImmediate"] }));
  afterEach(() => void jest.useRealTimers());

  test.each([true, false])("7.9 s is kept for good and 8.1 s is a full shutdown (video codec advertised: %s)", async (videoCodec) => {
    expect(await answerAfter(7_900, videoCodec)).toEqual(["kept", true, false, 1]);
    expect(await answerAfter(8_100, videoCodec)).toEqual(["publish_failed", false, true, 0]);
  });
});

test("server mute, server unmute and the user's mute in separate turns: the track is never opened after the user's mute", async () => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("turns");
  const publication = await wrapper.publishAudio(track);
  const { engine } = h.room as unknown as { engine: { emit(event: string, sid: string, muted: boolean): boolean } };
  engine.emit("remoteMute", "TR_1", true);
  await settle();
  engine.emit("remoteMute", "TR_1", false);
  await new Promise((resolve) => setImmediate(resolve));
  const from = h.native.calls.length;
  await publication.setMuted(true);
  engine.emit("remoteMute", "TR_1", false);
  await settle();
  expect(h.native.calls.slice(from)).toEqual(["enabled:turns:false"]);
  expect(publication.muted).toBe(true);
});
