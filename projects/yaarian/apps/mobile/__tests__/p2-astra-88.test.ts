import { CALL_ID, FRIEND, FRIENDSHIP, callAt, callEvent, makeHarness, settle, view, incoming, ringing } from "../test-support/callFakes";
import { apiError } from "../test-support/callFakes";


test("701 A GET started before Accept cannot authorize the later intent", async () => {
  const h = makeHarness();
  const call = incoming(h.clock);
  h.controller.handleEvent(ringing(call));
  h.controller.refresh();
  const old = h.api.last("get");
  h.controller.accept(h.controller.snapshot().gen, CALL_ID);
  old.resolve(view({ ...call, state: "accepted" }, true));
  await settle();
  expect(h.media.joins).toHaveLength(0);
  expect(old.signal?.aborted).toBe(true);
});

async function overflow() {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  for (const letter of "EFGHIJKLM") h.controller.handleEvent(callEvent("call.expired", "call_" + letter.repeat(22)));
  h.api.last("create").resolve(view(callAt(h.clock, { state: "accepted" })));
  await settle();
  expect(h.api.of("get")).toHaveLength(1);
  return h;
}

test("702 An accepted hint cannot bypass outstanding overflow verification", async () => {
  const h = await overflow();
  h.controller.handleEvent(callEvent("call.accepted"));
  expect(h.media.joins).toHaveLength(0);
});

test("702 An accepted create retains hangup authority while verifying overflow", async () => {
  const h = await overflow();
  h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
  expect(h.api.of("end")).toHaveLength(1);
  expect(h.api.of("cancel")).toHaveLength(0);
});

test("703 Recheck the bound deadline after notifying subscribers", async () => {
  const h = makeHarness();
  h.controller.subscribe(s => { if (s.phase === "outgoingRinging") h.clock.skip(1); });
  h.controller.start(FRIENDSHIP, FRIEND);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.api.last("create").resolve(view(callAt(h.clock, {}, 1)));
  await settle();
  expect(h.controller.snapshot().endedReason).toBe("expired");
  expect(h.media.joins).toHaveLength(0);
});

test("701 A stale ringing GET cannot swallow a joining foreground refresh", async () => {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  const call = callAt(h.clock);
  h.api.last("create").resolve(view(call));
  await settle();
  h.controller.refresh();
  const ringingRead = h.api.last("get");
  h.controller.handleEvent(callEvent("call.accepted"));
  expect(h.controller.snapshot().phase).toBe("joining");
  h.controller.refresh();
  ringingRead.resolve(view(call));
  await settle();
  expect(h.api.of("get")).toHaveLength(2);
  expect(ringingRead.signal?.aborted).toBe(true);
});

test("714 A late create cancel conflict must also correct to end for the proven caller", async () => {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  h.controller.hangUp(h.controller.snapshot().gen, null);
  const call = callAt(h.clock);
  h.api.last("create").resolve(view(call));
  await settle();
  h.api.last("cancel").reject(apiError("conflict", 409));
  await settle();
  expect(h.api.of("get")).toHaveLength(1);
  h.api.last("get").resolve(view({ ...call, state: "accepted" }));
  await settle();
  expect(h.api.of("end")).toHaveLength(1);
});
