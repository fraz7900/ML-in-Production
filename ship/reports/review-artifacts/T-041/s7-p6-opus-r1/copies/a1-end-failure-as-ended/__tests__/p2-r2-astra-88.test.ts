import { CALL_ID, FRIEND, incoming, makeHarness, ringing } from "../test-support/callFakes";

test("721 synchronous Block during GET cancellation must defeat Accept", () => {
  const h = makeHarness();
  h.controller.handleEvent(ringing(incoming(h.clock)));
  h.controller.refresh();
  const phases: string[] = [];
  h.controller.subscribe(s => phases.push(s.phase));
  h.api.last("get").signal!.addEventListener("abort", () => { void h.controller.blockPeer(FRIEND); });
  h.controller.accept(h.controller.snapshot().gen, CALL_ID);
  expect({ phases, accepts: h.api.of("accept").length, reason: h.controller.snapshot().endedReason })
    .toEqual({ phases: ["ended"], accepts: 0, reason: "blocked" });
});
