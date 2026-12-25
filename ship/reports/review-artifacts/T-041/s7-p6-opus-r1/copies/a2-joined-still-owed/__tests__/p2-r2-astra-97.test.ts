import { createAudioQueue, type AudioAck } from "../src/calls/audioQueue";
import { deferred } from "../test-support/storageFakes";

test.each([true, false])("705 no transfer during stop settlement, applied=%s", async applied => {
  const stop = deferred<AudioAck>();
  const ack: AudioAck = { applied: true, sessionActive: true, route: "default" };
  const bridge = { start: async () => ack, setRoute: async () => ack, stop: jest.fn(() => stop.promise) };
  const queue = createAudioQueue(bridge);
  const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
  await queue.start(lease);
  const stopped = queue.stop(lease);
  await Promise.resolve();
  expect(bridge.stop).toHaveBeenCalledTimes(1);
  stop.resolve({ ...ack, applied, sessionActive: !applied });
  // Probe each turn between the bridge acknowledgement and queue settlement.
  const grants = [];
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
    const next = queue.transfer(lease, 2);
    if (next) grants.push(next);
  }
  expect((await stopped).status).toBe(applied ? "done" : "failed");
  expect(grants).toEqual([]);
});
