import { RingingCall } from "@yaarian/shared";
import { CALL_B, CALL_ID, FRIEND, FRIENDSHIP, callEvent, ringingOutgoing, incoming, iso, makeHarness, ringing, settle } from "../test-support/callFakes";

it("F-T-015-505 retains a retired ID until ringExpiresAt with a 1 s server clock lead", () => {
  const h = makeHarness();
  const now = h.clock.now();
  const a = RingingCall.parse(incoming(h.clock, { createdAt: iso(now + 1000), ringExpiresAt: iso(now + 121000) }));
  h.controller.handleEvent(ringing(a));
  expect(h.controller.snapshot().phase).toBe("incomingRinging");
  h.controller.hangUp(h.controller.snapshot().gen, a.id);
  h.clock.skip(120000);
  h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
  h.controller.hangUp(h.controller.snapshot().gen, CALL_B);
  h.controller.dismiss(h.controller.snapshot().gen);
  h.controller.handleEvent(ringing(a));
  expect(h.controller.snapshot().phase).toBe("idle");
});

it("F-T-015-521 suppresses create when Close supersedes outgoingStarting before dispatch", () => {
  const h = makeHarness();
  h.controller.subscribe(s => {
    if (s.phase === "outgoingStarting") h.controller.hangUp(s.gen, s.callId);
  });
  h.controller.start(FRIENDSHIP, FRIEND);
  expect(h.controller.snapshot().endedReason).toBe("cancelled");
  expect(h.api.of("create")).toHaveLength(0);
});

it("F-T-015-521 keeps a busy decline after time advances and another decline prunes the map", () => {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  const a = ringing(incoming(h.clock));
  h.controller.handleEvent(a);
  h.clock.skip(1000);
  h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
  h.controller.handleEvent(a);
  expect(h.api.of("decline").map(p => p.args[0])).toEqual([CALL_ID, CALL_B]);
});

it("F-T-015-521 keeps a retired ID after time advances and another retirement prunes the map", () => {
  const h = makeHarness();
  const a = ringing(incoming(h.clock));
  h.controller.handleEvent(a);
  h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
  h.clock.skip(1000);
  h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
  h.controller.hangUp(h.controller.snapshot().gen, CALL_B);
  h.controller.dismiss(h.controller.snapshot().gen);
  h.controller.handleEvent(a);
  expect(h.controller.snapshot().phase).toBe("idle");
});

it("F-T-015-501 expires if the final millisecond elapses while notifying accepting", () => {
  const h = makeHarness();
  h.controller.handleEvent(ringing(incoming(h.clock)));
  h.clock.skip(59999);
  h.controller.subscribe(s => { if (s.phase === "accepting") h.clock.skip(1); });
  h.controller.accept(h.controller.snapshot().gen, CALL_ID);
  expect([h.api.of("accept").length, h.controller.snapshot().endedReason]).toEqual([0, "expired"]);
});

it("F-T-015-522 releases active media before a same-peer Block initiated by an abort callback", async () => {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  const room = h.media.joins[0]!;
  room.resolve(h.media.handle());
  await settle();
  expect(h.controller.snapshot().phase).toBe("active");
  room.signal.addEventListener("abort", () => { void h.controller.blockPeer(FRIEND); });
  h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
  expect(h.log.filter(x => x === "api:block" || x === "media:release").slice(0, 2))
    .toEqual(["media:release", "api:block"]);
});

