import {
  CONFIRM_TIMEOUT_MS,
  ConfirmFailure,
  ConfirmQueue,
  DETACHED,
  DISCARDED,
  RECEIPT_MEMORY_MS,
  type OfferKind,
  type Unresolved,
} from "../src/sync/confirmQueue";
import { deferred } from "../test-support/storageFakes";

// T-028 slice 3b-i (D-106): the confirm queue alone. An offer is only received until its own POST succeeds; offers are
// confirmed one at a time, each result is paired with its own offer, and a receipt is confirmed at most once.

interface Offer {
  receipt: string;
}
const offer = (receipt: string): Offer => ({ receipt });
const settle = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function queueHarness() {
  const posts: { receipt: string; answer: ReturnType<typeof deferred<number>> }[] = [];
  const timers: { delay: number; run: () => void; cancelled: boolean }[] = [];
  const unresolved: Unresolved[] = [];
  let nowMs = 0;
  const queue = new ConfirmQueue<Offer>({
    now: () => nowMs,
    receiptOf: (item) => item.receipt,
    confirm: (item) => {
      const answer = deferred<number>();
      posts.push({ receipt: item.receipt, answer });
      return answer.promise;
    },
    later: (run, delay) => {
      const timer = { delay, run, cancelled: false };
      timers.push(timer);
      return () => void (timer.cancelled = true);
    },
    onUnresolved: (value) => unresolved.push(value),
  });
  const outcomes: string[] = [];
  const add = (receipt: string, kind: OfferKind = "event") =>
    queue.enqueue(offer(receipt), kind, {
      done: (revision) => outcomes.push(`${receipt}:done:${revision}`),
      failed: (failure) => outcomes.push(`${receipt}:failed:${String(failure.cause)}`),
    });
  const advance = (ms: number) => void (nowMs += ms);
  return { queue, posts, timers, unresolved, outcomes, add, advance };
}

describe("ConfirmQueue", () => {
  it("confirms one offer at a time, in order, and pairs each revision with its own offer", async () => {
    const t = queueHarness();
    t.add("a");
    t.add("b");
    t.add("c");
    expect(t.posts.map((post) => post.receipt)).toEqual(["a"]); // b and c wait for their turn
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.posts.map((post) => post.receipt)).toEqual(["a", "b"]);
    t.posts[1]!.answer.resolve(2);
    await settle();
    t.posts[2]!.answer.resolve(3);
    await settle();
    expect(t.outcomes).toEqual(["a:done:1", "b:done:2", "c:done:3"]);
  });

  it("confirms a receipt only once, whatever the order of the PUT reply and its echo", async () => {
    const t = queueHarness();
    expect(t.add("x", "reply")).toBe(true);
    expect(t.add("x", "event")).toBe(false); // the identical echo
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.add("x", "event")).toBe(false); // still remembered after its confirmation
    expect(t.posts).toHaveLength(1);
  });

  // F-T-028-1802: the receipt memory is not a FIFO by enqueue count.
  it("recognises an active or queued receipt however many offers follow it", () => {
    const t = queueHarness();
    t.add("active", "reply");
    t.add("queued", "event");
    for (let i = 0; i < 200; i += 1) t.add(`burst-${i}`, "event");
    expect(t.add("active", "event")).toBe(false);
    expect(t.add("queued", "event")).toBe(false);
  });

  it("recognises a confirmed receipt after a burst, until the receipt itself can no longer be accepted", async () => {
    const t = queueHarness();
    t.add("mine", "reply");
    t.posts[0]!.answer.resolve(1);
    await settle();
    for (let i = 0; i < 200; i += 1) t.add(`burst-${i}`, "event");
    t.queue.discardQueued();
    expect(t.add("mine", "event")).toBe(false); // the older identical PUT echo: no second POST
    t.advance(RECEIPT_MEMORY_MS - 1);
    expect(t.add("mine", "event")).toBe(false);
    t.advance(1);
    expect(t.add("mine", "event")).toBe(true); // past its lifetime the server would refuse it anyway
  });

  it("also recognises a receipt that was discarded, released or failed, for the same time", async () => {
    const t = queueHarness();
    t.add("active", "event");
    t.add("discarded", "event");
    t.queue.discardQueued();
    t.add("released", "event");
    t.queue.releaseQueued(DETACHED);
    t.posts[0]!.answer.reject(new Error("offline"));
    await settle();
    for (const receipt of ["active", "discarded", "released"]) expect(t.add(receipt, "event")).toBe(false);
    t.advance(RECEIPT_MEMORY_MS);
    expect(t.add("discarded", "event")).toBe(true);
  });

  it("gives up on a POST that does not answer and ignores its late callback", async () => {
    const t = queueHarness();
    t.add("a");
    t.add("b");
    expect(t.timers[0]!.delay).toBe(CONFIRM_TIMEOUT_MS);
    t.timers[0]!.run();
    await settle();
    expect(t.outcomes).toEqual(["a:failed:timeout"]);
    expect(t.posts.map((post) => post.receipt)).toEqual(["a", "b"]); // the next offer goes out
    t.posts[0]!.answer.resolve(9); // the given-up POST answers late
    await settle();
    expect(t.outcomes).toEqual(["a:failed:timeout"]);
  });

  it("reports a refused POST as a failure carrying the transport error", async () => {
    const t = queueHarness();
    const refusal = new Error("conflict");
    t.add("a");
    t.posts[0]!.answer.reject(refusal);
    await settle();
    expect(t.outcomes).toEqual(["a:failed:Error: conflict"]);
    expect(t.timers[0]!.cancelled).toBe(true); // the timeout of a settled POST is cancelled
  });

  // F-T-028-1801: the first version excluded reads ("reads are not counted"); a GET offer awaiting its POST is as
  // unresolved as any other, so the view must show "checking" (the assertion was wrong, not the finding).
  it("counts the unresolved offers: all of them (a GET's included), and those that came from another session", async () => {
    const t = queueHarness();
    t.add("a", "event");
    t.add("b", "reply");
    t.add("c", "read");
    expect(t.unresolved.at(-1)).toEqual({ total: 3, foreign: 1 });
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.unresolved.at(-1)).toEqual({ total: 2, foreign: 0 });
  });

  it("discards the queued offers of a recovery read, failing the queued reads quietly and keeping the one in flight", async () => {
    const t = queueHarness();
    t.add("active", "event");
    t.add("queued-event", "event");
    t.add("queued-read", "read");
    t.queue.discardQueued();
    expect(t.outcomes).toEqual([`queued-read:failed:${DISCARDED}`]);
    expect(t.unresolved.at(-1)).toEqual({ total: 1, foreign: 1 });
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.posts.map((post) => post.receipt)).toEqual(["active"]); // nothing queued is sent
    expect(t.outcomes).toEqual([`queued-read:failed:${DISCARDED}`, "active:done:1"]);
  });

  it("stop refuses new offers, delivers no late result and fails the reads that wait", async () => {
    const t = queueHarness();
    t.add("event", "event");
    t.add("read", "read");
    t.queue.stop();
    expect(t.outcomes).toEqual(["read:failed:stopped"]);
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.add("later", "event")).toBe(false);
    expect(t.outcomes).toEqual(["read:failed:stopped"]);
    expect(new ConfirmFailure("x").cause).toBe("x");
  });

  it("releases the queued offers that are not my own PUT reply, failing them as detached, and keeps the replies queued", async () => {
    const t = queueHarness();
    t.add("active", "event");
    t.add("queued-event", "event");
    t.add("queued-reply", "reply");
    t.add("queued-read", "read");
    t.queue.releaseQueued(DETACHED);
    expect(t.outcomes).toEqual([`queued-event:failed:${DETACHED}`, `queued-read:failed:${DETACHED}`]);
    expect(t.unresolved.at(-1)).toEqual({ total: 2, foreign: 1 }); // the offer in flight and the queued reply
    t.posts[0]!.answer.resolve(1);
    await settle();
    expect(t.posts.map((post) => post.receipt)).toEqual(["active", "queued-reply"]); // the reply is still confirmed
    t.posts[1]!.answer.resolve(2);
    await settle();
    expect(t.outcomes.slice(2)).toEqual(["active:done:1", "queued-reply:done:2"]);
  });

  it("releasing with nothing to release changes nothing", () => {
    const t = queueHarness();
    t.add("active", "event");
    t.add("queued-reply", "reply");
    const before = t.unresolved.length;
    t.queue.releaseQueued(DETACHED);
    expect(t.outcomes).toEqual([]);
    expect(t.unresolved).toHaveLength(before);
  });
});
