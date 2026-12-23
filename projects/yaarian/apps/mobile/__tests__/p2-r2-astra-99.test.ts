import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, joinRequest } from "../test-support/mediaFakes";

test("722 acquisition carries the exact lease ID returned by transfer", async () => {
  const log: string[] = [];
  const capture = new FakeCapture(log);
  const audio = createAudioQueue(new FakeAudioBridge(log));
  const transfer = jest.spyOn(audio, "transfer");
  const media = createLiveKitMedia({
    sessionId: "S", environment: "production", createRoom: () => new FakeRoom(log), audio, capture, captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined }, now: () => START_MS,
  });
  const session = await media.join(joinRequest());
  session.beginCapture(4);
  await flush();
  expect(transfer).toHaveBeenCalledTimes(1);
  const active = transfer.mock.results[0]!.value;
  expect(active).toMatchObject({ owner: { gen: 4 } });
  expect(capture.acquires).toHaveLength(1);
  expect(capture.acquires[0]!.leaseId).toBe(active.id);
});
