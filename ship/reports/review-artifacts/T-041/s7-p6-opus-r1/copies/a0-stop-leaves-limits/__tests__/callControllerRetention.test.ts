import { CALL_ID, acceptingCall, callEvent, incoming, makeHarness, ringing, settle, view } from "../test-support/callFakes";

/** F-T-015-505: a retired id is remembered until ITS OWN ring deadline, also for a call that was joined first. */
describe("retired call ids are remembered until the call's own ring deadline", () => {
  it("a call that was accepted and joined is not reopened by a replayed ring after Close and dismiss", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(call));
    expect(h.controller.snapshot().phase).toBe("idle");
  });

  it("a ring replayed after a server-side cancel is ignored while its window is open", () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.handleEvent(callEvent("call.cancelled"));
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(call));
    expect(h.controller.snapshot().phase).toBe("idle");
  });
});
