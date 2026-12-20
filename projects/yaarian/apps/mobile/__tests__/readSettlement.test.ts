import { ConfirmQueue, type OfferKind } from "../src/sync/confirmQueue";
import { RevisionResource } from "../src/sync/revisionResource";

// T-028 slice 3b-i fix pass 2 (F-T-028-1822): settling a GET's confirmation never publishes the state the read is about to
// replace as verified, on success or on loss. The read applies its result a few microtasks after the queue settles.

type Value = { mutual: boolean; revision: number };
const tick = () => new Promise((resolve) => setImmediate(resolve));

function harness(confirm: () => Promise<number>) {
  const queue: ConfirmQueue<string> = new ConfirmQueue<string>({
    receiptOf: (receipt) => receipt,
    confirm,
    later: () => () => undefined,
    onUnresolved: (unresolved) => resource.setUnresolved(unresolved),
  });
  const resource: RevisionResource<Value, { mutual: boolean }> = new RevisionResource<Value, { mutual: boolean }>({
    read: async () => {
      try {
        const revision = await new Promise<number>((done, failed) => void queue.enqueue("OFF", "read", { done, failed }));
        return { mutual: false, revision };
      } catch (failure) {
        resource.doubt(); // what the consent view does for a lost confirmation
        throw failure;
      }
    },
    write: async () => null,
    fields: { mutual: (value) => value.mutual },
    same: (a, b) => a.revision === b.revision,
    revision: (value) => value.revision,
    isAmbiguous: () => false,
    describe: () => null,
  });
  resource.offer({ mutual: true, revision: 1 });
  const verifiedMutual: boolean[] = [];
  resource.subscribe(() => {
    const { checking, confirmed } = resource.getSnapshot();
    if (!checking && confirmed) verifiedMutual.push(confirmed.mutual);
  });
  return { queue, resource, verifiedMutual };
}

describe("a GET confirmation settling (F-T-028-1822)", () => {
  it("a lost confirmation keeps checking until the read has recorded its doubt: the old mutual value is never verified", async () => {
    const t = harness(() => Promise.reject(new Error("lost")));
    await t.resource.refresh().catch(() => undefined);
    expect(t.verifiedMutual).toEqual([]);
    expect(t.resource.getSnapshot()).toMatchObject({ checking: true, confirmed: { revision: 1 } });
  });

  it("a confirmed read ends with the new state verified, and checking is released only after it", async () => {
    const t = harness(async () => 2);
    await t.resource.refresh();
    expect(t.verifiedMutual).toEqual([false]);
    expect(t.resource.getSnapshot()).toMatchObject({ checking: false, confirmed: { revision: 2, mutual: false } });
  });

  it("an event or a reply settling holds nothing back: only a GET's settlement waits for its read", async () => {
    const seen: unknown[] = [];
    let kind: OfferKind = "event";
    const queue = new ConfirmQueue<string>({
      receiptOf: (receipt) => receipt,
      confirm: async () => 2,
      later: () => () => undefined,
      onUnresolved: (unresolved) => seen.push(unresolved),
    });
    queue.enqueue("a", kind, { done: () => undefined, failed: () => undefined });
    await tick();
    expect(seen.at(-1)).toEqual({ total: 0, foreign: 0 });
    kind = "read";
    queue.enqueue("b", kind, { done: () => undefined, failed: () => undefined });
    await tick();
    expect(seen.at(-1)).toEqual({ total: 0, foreign: 0, readSettled: true });
  });
});
