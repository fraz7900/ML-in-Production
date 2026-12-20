import { ConfirmQueue, DETACHED, type OfferKind, type Unresolved } from "../src/sync/confirmQueue";
import { ApiError } from "../src/api/errors";
import { loadedHarness, state, tick } from "../test-support/receiptHarness";
import { deferred } from "../test-support/storageFakes";

// T-028 slice 3 fix pass (Astra round 1): edges the reviewer's probes do not cover.

describe("ConfirmQueue.promote (F-T-028-1806)", () => {
  function setup() {
    const unresolved: Unresolved[] = [];
    const settled: string[] = [];
    const answers: ReturnType<typeof deferred<number>>[] = [];
    const queue = new ConfirmQueue<string>({
      receiptOf: (offer) => offer,
      confirm: () => {
        const answer = deferred<number>();
        answers.push(answer);
        return answer.promise;
      },
      onUnresolved: (value) => unresolved.push(value),
      later: () => () => undefined,
    });
    const add = (receipt: string, kind: OfferKind) =>
      queue.enqueue(receipt, kind, {
        done: (revision, as) => settled.push(`${receipt}:done:${revision}:${as}`),
        failed: (failure) => settled.push(`${receipt}:failed:${String(failure.cause)}`),
      });
    return { queue, unresolved, settled, answers, add };
  }

  it("turns a pending event into the writer's reply: not foreign, kept by a detach, reported as a reply when it settles", async () => {
    const t = setup();
    t.add("active", "event");
    t.add("echo", "event");
    expect(t.unresolved.at(-1)).toEqual({ total: 2, foreign: 2 });
    expect(t.queue.promote("echo")).toBe(true);
    expect(t.unresolved.at(-1)).toEqual({ total: 2, foreign: 1 });
    t.queue.releaseQueued(DETACHED);
    expect(t.settled).toEqual([]); // my reply stays queued (an event would have been released)
    t.answers[0]!.resolve(1);
    await tick();
    t.answers[1]!.resolve(2);
    await tick();
    expect(t.settled).toEqual(["active:done:1:event", "echo:done:2:reply"]);
  });

  it("promotes the active job too, and refuses an unknown, a settled or a non-event receipt", async () => {
    const t = setup();
    t.add("first", "event");
    expect(t.queue.promote("first")).toBe(true); // the active one
    t.add("read", "read");
    expect(t.queue.promote("read")).toBe(false);
    expect(t.queue.promote("nobody")).toBe(false);
    t.answers[0]!.resolve(1);
    await tick();
    expect(t.queue.promote("first")).toBe(false); // already settled: its reply is old news
  });
});

describe("the consent view after a 404 and after a close (F-T-028-1804, -1805)", () => {
  it("a 404 retires the resource: the held enable is never sent and the friend is not callable", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    t.event(state(true)); // an offer from elsewhere is being confirmed: an enable waits for it
    t.sync.flip(true);
    expect(t.puts).toHaveLength(0);
    t.posts[1]!.fail(new ApiError("not_found", 404)); // the friendship is gone
    await tick();
    expect(t.puts).toHaveLength(0);
    expect(t.sync.getSnapshot()).toMatchObject({ view: { canCall: false }, notice: "This friend is no longer available." });
  });

  it("closing the sync while an enable waits for an offer sends nothing", async () => {
    const t = await loadedHarness(state(false));
    t.hold();
    t.event(state(true));
    t.sync.flip(true);
    t.sync.close();
    await tick();
    expect(t.puts).toHaveLength(0);
  });
});

describe("refresh coalescing and attach (F-T-028-1807, -1811)", () => {
  it("a queued trigger resolves when the sync closes: it never hangs", async () => {
    const t = await loadedHarness(state(false));
    t.sync.resync(); // active
    t.sync.resync(); // queued
    t.sync.close();
    await tick();
    expect(t.gets).toHaveLength(2); // the queued follow-up never reads on a closed resource
  });

  it("a load after the attach turn reads on its own: only the same-turn load joins the owed read", async () => {
    const t = await loadedHarness(state(false));
    t.sync.dispose();
    t.event(state(true)); // detached: owed as one read
    t.sync.attach();
    await tick(); // the view's effect has finished
    expect(t.gets).toHaveLength(2); // the owed read
    void t.sync.load();
    expect(t.gets).toHaveLength(3); // an explicit load is a read of its own
  });
});
