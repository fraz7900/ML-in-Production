import { createAudioQueue, type AudioAck } from "../src/calls/audioQueue";
import { deferred } from "../test-support/storageFakes";

/** T-015 phase 2 round-2 fix pass, slice 2d.2 (F-T-015-705): the guard holds until ownership is updated. */
const ACTIVE: AudioAck = { applied: true, sessionActive: true, route: "default" };
const TURNS = 12;

function setup(stop: () => Promise<AudioAck>) {
  const bridge = { start: jest.fn(async () => ACTIVE), setRoute: jest.fn(async () => ACTIVE), stop: jest.fn(stop) };
  return { queue: createAudioQueue(bridge), bridge };
}

/** Transfers probed on every microtask turn from `from` on: which of them were granted. */
async function probe(queue: ReturnType<typeof createAudioQueue>, lease: Parameters<ReturnType<typeof createAudioQueue>["transfer"]>[0]) {
  const grants: unknown[] = [];
  for (let turn = 0; turn < TURNS; turn += 1) {
    await Promise.resolve();
    const next = queue.transfer(lease, 2);
    if (next !== null) grants.push(next);
  }
  return grants;
}

describe("705 no transfer at any turn between the native acknowledgement and the queue settling", () => {
  test("a rejected native stop never grants a transfer, and the result is failed", async () => {
    const wait = deferred<AudioAck>();
    const { queue } = setup(() => wait.promise);
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    const stopped = queue.stop(lease);
    await Promise.resolve();
    wait.reject(new Error("native"));
    expect(await probe(queue, lease)).toEqual([]);
    await expect(stopped).resolves.toEqual({ status: "failed" });
  });

  test("after a confirmed stop the lease owns nothing, so transfer stays refused", async () => {
    const { queue } = setup(async () => ({ applied: true, sessionActive: false, route: "default" }));
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    await expect(queue.stop(lease)).resolves.toMatchObject({ status: "done" });
    expect(queue.transfer(lease, 2)).toBeNull();
  });

  test("after an unconfirmed stop the session is uncertain, so transfer stays refused", async () => {
    const { queue } = setup(async () => ({ applied: false, sessionActive: true, route: "default" }));
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    await expect(queue.stop(lease)).resolves.toEqual({ status: "failed" });
    expect(queue.transfer(lease, 2)).toBeNull();
  });

  test("an owner with no stop at all still transfers at every turn until it does", async () => {
    const { queue } = setup(async () => ({ applied: true, sessionActive: false, route: "default" }));
    const lease = queue.open({ sessionId: "S", callId: "A", gen: 1 });
    await queue.start(lease);
    const next = queue.transfer(lease, 2);
    expect(next).not.toBeNull();
    expect(queue.isCurrent(lease)).toBe(false);
  });
});
