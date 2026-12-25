import { createAudioQueue, type AudioAck } from "../src/calls/audioQueue";
import { deferred } from "../test-support/storageFakes";

/** T-015 phase 2 fix pass, slice 2d.2 (F-T-015-705): behaviour beyond the reviewer's reproduction. */
const ACTIVE: AudioAck = { applied: true, sessionActive: true, route: "default" };
const STOPPED: AudioAck = { applied: true, sessionActive: false, route: "default" };
const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

function setup() {
  const stops: ReturnType<typeof deferred<AudioAck>>[] = [];
  const bridge = {
    start: jest.fn(async () => ACTIVE),
    setRoute: jest.fn(async () => ACTIVE),
    stop: jest.fn(() => {
      const wait = deferred<AudioAck>();
      stops.push(wait);
      return wait.promise;
    }),
  };
  return { queue: createAudioQueue(bridge), bridge, stops };
}

describe("705 a stopping owner cannot be transferred", () => {
  test("transfer is refused while the native stop is pending, and a failed stop keeps it refused", async () => {
    const { queue, stops } = setup();
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    const stopped = queue.stop(lease);
    await flush();
    expect(queue.transfer(lease, 2)).toBeNull();
    stops[0]!.reject(new Error("native"));
    await expect(stopped).resolves.toEqual({ status: "failed" });
    expect(queue.transfer(lease, 2)).toBeNull();
  });

  test("a new generation then starts its own session after the old stop completed", async () => {
    const { queue, bridge, stops } = setup();
    const first = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(first);
    const stopped = queue.stop(first);
    await flush();
    const second = queue.open({ sessionId: "S", callId: "B", gen: 2 });
    const started = queue.start(second);
    await flush();
    expect(bridge.start).toHaveBeenCalledTimes(1); // the second start waits behind the pending stop
    stops[0]!.resolve(STOPPED);
    await stopped;
    await expect(started).resolves.toMatchObject({ status: "done" });
    expect(bridge.start).toHaveBeenCalledTimes(2);
    expect(queue.transfer(second, 3)).not.toBeNull();
  });

  test("with no stop in flight the confirmed owner still transfers, and the old lease is stale at once", async () => {
    const { queue } = setup();
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    const next = queue.transfer(lease, 2);
    expect(next).not.toBeNull();
    expect(queue.isCurrent(lease)).toBe(false);
  });

  test("a queued stop that has not reached native yet does not block the transfer, and then stops nothing", async () => {
    const { queue, bridge } = setup();
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    const blocker = deferred<AudioAck>();
    bridge.setRoute.mockImplementationOnce(() => blocker.promise);
    void queue.setRoute(lease, "speaker");
    const stopped = queue.stop(lease); // waits behind the route command
    await flush();
    const next = queue.transfer(lease, 2);
    expect(next).not.toBeNull();
    blocker.resolve(ACTIVE);
    await expect(stopped).resolves.toEqual({ status: "stale" });
    expect(bridge.stop).not.toHaveBeenCalled();
  });
});
