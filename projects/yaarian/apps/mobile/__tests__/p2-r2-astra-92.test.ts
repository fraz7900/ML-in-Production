import { CALL_B, callEvent, endedEvent, incoming, makeHarness, ringing, ringingOutgoing, settle } from "../test-support/callFakes";

test("724 disconnected handoff cleanup cannot retire a replacement ring", async () => {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  const failed = h.media.handle({ roomConnected: false, peerPresent: true, publication: null });
  const release = failed.release;
  failed.release = () => {
    release();
    h.controller.handleEvent(endedEvent());
    h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
  };
  h.media.joins[0]!.resolve(failed);
  await settle();
  expect(failed.released).toBe(1);
  expect(h.controller.snapshot()).toMatchObject({ callId: CALL_B, phase: "incomingRinging", endedReason: null });
});
