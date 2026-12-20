import { createSnapshotStore } from "../src/calls/snapshotStore";
import { makeHarness, incoming, ringing, CALL_ID } from "../test-support/callFakes";

describe("call snapshot store (useSyncExternalStore needs a stable snapshot)", () => {
  test("getSnapshot returns the SAME object until the controller changes", () => {
    const h = makeHarness();
    const store = createSnapshotStore(h.controller);
    const first = store.getSnapshot();
    expect(store.getSnapshot()).toBe(first);
    expect(first.phase).toBe("idle");
  });

  test("a change produces a new snapshot object and notifies subscribers once per change", () => {
    const h = makeHarness();
    const store = createSnapshotStore(h.controller);
    const before = store.getSnapshot();
    let notified = 0;
    store.subscribe(() => (notified += 1));
    h.controller.handleEvent(ringing(incoming(h.clock)));
    expect(notified).toBe(1);
    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(after).toMatchObject({ phase: "incomingRinging", callId: CALL_ID });
    expect(store.getSnapshot()).toBe(after);
  });

  test("unsubscribing stops notifications", () => {
    const h = makeHarness();
    const store = createSnapshotStore(h.controller);
    let notified = 0;
    const off = store.subscribe(() => (notified += 1));
    off();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    expect(notified).toBe(0);
  });

  test("getSnapshot is fresh even with no subscriber (a read after a change sees the change)", () => {
    const h = makeHarness();
    const store = createSnapshotStore(h.controller);
    store.getSnapshot();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    expect(store.getSnapshot().phase).toBe("incomingRinging");
  });
});

describe("snapshot equality looks at every field", () => {
  const base = { phase: "active", gen: 3, callId: CALL_ID, role: "caller", peerId: "p", friendshipId: "f", endedReason: null, overlay: true, ringExpiresAtMs: null, connected: false } as const;
  const storeOver = (next: () => unknown) => createSnapshotStore({ snapshot: next, subscribe: () => () => undefined } as never);

  test.each([["gen", { gen: 4 }], ["connected", { connected: true }], ["phase", { phase: "ended" }], ["endedReason", { endedReason: "hangup" }], ["overlay", { overlay: false }], ["ringExpiresAtMs", { ringExpiresAtMs: 5 }], ["callId", { callId: null }]])(
    "a change in only %s gives a new snapshot",
    (_name, change) => {
      let current: object = base;
      const store = storeOver(() => ({ ...current }));
      const first = store.getSnapshot();
      current = { ...base, ...change };
      expect(store.getSnapshot()).not.toBe(first);
      expect(store.getSnapshot()).toMatchObject(change);
    },
  );

  test("identical fields keep the same object", () => {
    const store = storeOver(() => ({ ...base }));
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });
});
