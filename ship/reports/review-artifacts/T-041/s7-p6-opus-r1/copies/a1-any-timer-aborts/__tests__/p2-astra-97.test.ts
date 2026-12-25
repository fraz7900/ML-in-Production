import { createAudioQueue, type AudioAck } from "../src/calls/audioQueue";
import { deferred } from "../test-support/storageFakes";
test("705 Transfer cannot claim a session with a stop in flight", async () => {
  const stop = deferred<AudioAck>();
  const ack: AudioAck = { applied: true, sessionActive: true, route: "default" };
  const bridge = { start: async () => ack, setRoute: async () => ack, stop: jest.fn(() => stop.promise) };
  const queue = createAudioQueue(bridge);
  const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
  await queue.start(lease);
  const stopped = queue.stop(lease);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(bridge.stop).toHaveBeenCalledTimes(1);
  const active = queue.transfer(lease, 2);
  stop.resolve({ ...ack, sessionActive: false });
  await stopped;
  expect(active).toBeNull();
});
