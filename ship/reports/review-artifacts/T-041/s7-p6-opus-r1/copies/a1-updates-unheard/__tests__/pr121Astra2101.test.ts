// F-T-014-2101. Run under apps/mobile/__tests__ alongside callControllerAcceptMarker.test.ts.
import * as tokenFakes from "../test-support/callFakes";

test("unanswered device sends zero token requests on the accepted hint", async () => {
  const h = tokenFakes.makeHarness();
  h.controller.handleEvent(tokenFakes.ringing(tokenFakes.incoming(h.clock)));
  h.controller.handleEvent(tokenFakes.callEvent("call.accepted"));
  await tokenFakes.settle();
  expect(h.controller.snapshot().endedReason).toBe("answeredElsewhere");
  expect(h.log.filter(item => item === "api:token")).toHaveLength(0);
  expect(h.media.joins).toHaveLength(0);
  expect(h.api.of("end")).toHaveLength(0);
});
