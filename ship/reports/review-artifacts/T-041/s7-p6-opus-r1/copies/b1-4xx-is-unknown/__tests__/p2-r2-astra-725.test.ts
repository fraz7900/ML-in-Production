import { FRIEND, FRIENDSHIP, callAt, callEvent, makeHarness, settle, view } from "../test-support/callFakes";

test("725 a stale ringing read after overflow cannot settle known acceptance", async () => {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  for (const letter of "EFGHIJKLM") h.controller.handleEvent(callEvent("call.expired", "call_" + letter.repeat(22)));
  const call = callAt(h.clock);
  h.api.last("create").resolve(view(call));
  await settle();
  expect(h.api.of("get")).toHaveLength(1);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.api.last("get").resolve(view(call));
  await settle();
  h.controller.handleEvent(callEvent("call.accepted"));
  expect(h.media.joins).toHaveLength(0);
  expect(h.api.of("get")).toHaveLength(2);
  h.api.last("get").resolve(view({ ...call, state: "accepted" }));
  await settle();
  expect(h.media.joins).toHaveLength(1);
});
