import { RingingCall } from "@yaarian/shared";
import { CALL_B, CALL_C, CALL_ID, FRIEND, acceptingCall, callEvent, incoming, iso, makeHarness, ringing, ringingOutgoing, settle, view } from "../test-support/callFakes";

it("keeps a retired active call across two later retirements until one ms before its own deadline", async () => {
  const h = makeHarness();
  const t = h.clock.now();
  const a = RingingCall.parse(incoming(h.clock, { createdAt: iso(t + 1000), ringExpiresAt: iso(t + 121000) }));
  await acceptingCall(h, a);
  h.api.last("accept").resolve(view({ ...a, state: "accepted" }, true));
  await settle();
  h.media.joins[0]!.resolve(h.media.handle());
  await settle();
  expect(h.controller.snapshot().phase).toBe("active");
  h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
  for (const [id, delta] of [[CALL_B, 1000], [CALL_C, 119999]] as const) {
    h.clock.skip(delta);
    h.controller.handleEvent(ringing(incoming(h.clock, { id })));
    expect(h.controller.snapshot().callId).toBe(id);
    h.controller.hangUp(h.controller.snapshot().gen, id);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(a));
    expect(h.controller.snapshot().phase).toBe("idle");
  }
});

it("expires A during notification without sending or disturbing replacement B", () => {
  const h = makeHarness();
  h.controller.handleEvent(ringing(incoming(h.clock)));
  h.clock.skip(59999);
  h.controller.subscribe(s => {
    if (s.phase === "accepting") h.clock.skip(2);
    if (s.endedReason === "expired") h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
  });
  h.controller.accept(h.controller.snapshot().gen, CALL_ID);
  expect(h.api.of("accept")).toHaveLength(0);
  expect(h.controller.snapshot()).toMatchObject({ phase: "incomingRinging", callId: CALL_B });
});

it("finishes the release callback before abort can dispatch Block", async () => {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  const room = h.media.joins[0]!;
  room.resolve({ release: () => { h.log.push("released"); } });
  await settle();
  room.signal.addEventListener("abort", () => { void h.controller.blockPeer(FRIEND); });
  h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
  expect(h.log.slice(-3)).toEqual(["released", "api:block", "api:end"]);
});
