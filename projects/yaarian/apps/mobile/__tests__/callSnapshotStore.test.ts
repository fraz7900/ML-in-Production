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
