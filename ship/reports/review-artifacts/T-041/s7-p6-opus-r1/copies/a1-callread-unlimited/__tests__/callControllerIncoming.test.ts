import { ApiError } from "../src/api/errors";
import {
  CALL_B,
  CALL_ID,
  FRIEND,
  ME,
  OTHER,
  OTHER_FRIENDSHIP,
  acceptingCall,
  apiError,
  callEvent,
  incoming,
  makeHarness,
  ringing,
  settle,
  view,
} from "../test-support/callFakes";

describe("incoming ring", () => {
  it("rings for a valid call addressed to this account and arms its deadline", () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    expect(h.controller.snapshot()).toMatchObject({ phase: "incomingRinging", callId: CALL_ID, role: "callee", peerId: FRIEND, overlay: true });
    expect(h.clock.pendingTimers()).toBe(1);
  });

  it.each([
    ["addressed to someone else", { callee: OTHER }],
    ["an already expired ring", { ringExpiresAt: "2026-12-16T11:59:59.000Z", createdAt: "2026-12-16T11:58:59.000Z" }],
  ])("ignores %s", (_name, overrides) => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock, overrides)));
    expect(h.controller.snapshot().phase).toBe("idle");
    expect(h.api.requests).toHaveLength(0);
  });

  it("declines a distinct ring while busy exactly once, by its own id, without touching the slot", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const before = h.controller.snapshot();
    const busy = incoming(h.clock, { id: CALL_B });
    h.controller.handleEvent(ringing(busy));
    h.controller.handleEvent(ringing(busy));
    await settle();
    expect(h.api.of("decline")).toHaveLength(1);
    expect(h.api.last("decline").args).toEqual([CALL_B]);
    expect(h.controller.snapshot()).toEqual(before);
  });

  it("does not ring again for a ring it declined while busy, once the slot is free", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const busy = incoming(h.clock, { id: CALL_B });
    h.controller.handleEvent(ringing(busy));
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(busy));
    await settle();
    expect(h.controller.snapshot().phase).toBe("idle");
    expect(h.api.of("decline").map((request) => request.args[0])).toEqual([CALL_B, CALL_ID]);
  });

  it("remembers more than 32 retired calls for the whole ring window", () => {
    const h = makeHarness();
    const first = incoming(h.clock, { id: "call_" + "0".repeat(22) });
    for (let n = 0; n < 40; n += 1) {
      const ring = n === 0 ? first : incoming(h.clock, { id: `call_${String(n).padStart(22, "0")}` });
      h.controller.handleEvent(ringing(ring));
      h.controller.hangUp(h.controller.snapshot().gen, ring.id);
      h.controller.dismiss(h.controller.snapshot().gen);
    }
    h.controller.handleEvent(ringing(first));
    expect(h.controller.snapshot().phase).toBe("idle");
  });

  it("ignores a repeated ring for the current call and for a retired one", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.handleEvent(ringing(call));
    expect(h.controller.snapshot().gen).toBe(1);
    expect(h.api.requests).toHaveLength(0);
    h.controller.hangUp(1, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(call));
    expect(h.controller.snapshot().phase).toBe("idle");
  });

  it("releases the overlay when the ring expires locally with no socket event, live one ms before", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const ringingGen = h.controller.snapshot().gen;
    h.clock.advance(59_999);
    expect(h.controller.snapshot().phase).toBe("incomingRinging");
    h.clock.advance(1);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", overlay: false });
    expect(h.controller.snapshot().gen).toBeGreaterThan(ringingGen);
  });

  it("expires at equality even when the timer is delayed, on the next foreground check", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.clock.skip(60_000);
    expect(h.controller.snapshot().phase).toBe("incomingRinging");
    h.controller.checkDeadlines();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
  });
});

describe("accept gate (D-112)", () => {
  it("sends no accept request with the rollout switch off, but decline still works", async () => {
    const h = makeHarness({ acceptEnabled: false });
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const { gen } = h.controller.snapshot();
    h.controller.accept(gen, CALL_ID);
    await settle();
    expect(h.api.of("accept")).toHaveLength(0);
    expect(h.controller.snapshot()).toMatchObject({ phase: "incomingRinging", gen });
    h.controller.hangUp(gen, CALL_ID);
    await settle();
    expect(h.api.of("decline")).toHaveLength(1);
    expect(h.media.joins).toHaveLength(0);
  });

  it("sends exactly one accept with the switch on and enters accepting", async () => {
    const h = makeHarness({ acceptEnabled: true });
    const { snapshot } = await acceptingCall(h);
    expect(snapshot.phase).toBe("accepting");
    expect(h.api.of("accept")).toHaveLength(1);
    expect(h.api.last("accept").args).toEqual([CALL_ID]);
  });

  it.each([
    ["a stale generation", (gen: number) => [gen + 5, CALL_ID] as const],
    ["a null call id", (gen: number) => [gen, null] as const],
    ["another call id", (gen: number) => [gen, CALL_B] as const],
  ])("ignores an accept intent with %s", async (_name, intent) => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const { gen } = h.controller.snapshot();
    const [intentGen, intentId] = intent(gen);
    h.controller.accept(intentGen, intentId);
    await settle();
    expect(h.api.of("accept")).toHaveLength(0);
    expect(h.controller.snapshot().phase).toBe("incomingRinging");
  });
});

describe("incoming acceptance fails closed (F-T-015-101)", () => {
  it("ends answeredElsewhere on an unsolicited call.accepted, with no token, room or mic", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenRequests).toHaveLength(0);
    expect(h.api.requests).toHaveLength(0);
  });

  it("leaves the ring intact on a wrong-id accepted hint", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const before = h.controller.snapshot();
    h.controller.handleEvent(callEvent("call.accepted", CALL_B));
    expect(h.controller.snapshot()).toEqual(before);
  });

  it("joins only with the positive marker on a fully matching accept reply", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
    expect(h.media.joins[0]).toMatchObject({ callId: CALL_ID });
  });

  it.each([
    ["marker false (the losing session)", false],
    ["no marker (the legacy view)", undefined],
  ])("ends answeredElsewhere with zero media on an accepted reply with %s", async (_name, marker) => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, marker));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });
});

describe("mismatched accept reply (F-T-015-101/107)", () => {
  const cases: readonly [string, Record<string, string>][] = [
    ["another call id", { id: CALL_B }],
    ["another caller", { caller: OTHER }],
    ["another callee", { callee: OTHER }],
    ["swapped roles", { caller: ME, callee: FRIEND }],
    ["another friendship", { friendshipId: OTHER_FRIENDSHIP }],
  ];
  it.each(cases)("tears down on %s with no media and no action toward a foreign id", async (_name, overrides) => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, ...overrides, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "mismatch" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.requests.map((request) => request.op)).toEqual(["accept"]);
  });

  it("tears down on a ringing state in an accept reply", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view(call, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "mismatch" });
    expect(h.media.joins).toHaveLength(0);
  });

  it("ends with the authoritative reason on a terminal accept reply", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "cancelled" }));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "cancelled" });
  });
});

describe("accept failures (F-T-015-301)", () => {
  it.each(["no_mutual_consent", "receiving_off", "quiet_hours", "not_warmed_up", "blocked", "suspended", "not_friends", "not_adult"] as const)(
    "tears down with the real reason on a %s refusal",
    async (code) => {
      const h = makeHarness();
      await acceptingCall(h);
      h.api.last("accept").reject(apiError(code, 409));
      await settle();
      expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: code });
      expect(h.media.joins).toHaveLength(0);
      expect(h.api.requests.map((request) => request.op)).toEqual(["accept"]);
    },
  );

  it.each([
    ["a conflict", apiError("conflict", 409)],
    ["ring_expired", apiError("ring_expired", 409)],
    ["a provisioning 503", apiError("internal", 503)],
    ["a transport failure", new ApiError("network", 0)],
  ])("stays accepting on %s and never replays the accept", async (_name, error) => {
    const h = makeHarness();
    await acceptingCall(h);
    h.api.last("accept").reject(error);
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(h.api.of("accept")).toHaveLength(1);
    expect(h.media.joins).toHaveLength(0);
  });

  it.each([apiError("not_found", 404), apiError("invalid_request", 400)])("tears down on a definitive %s failure", async (error) => {
    const h = makeHarness();
    await acceptingCall(h);
    h.api.last("accept").reject(error);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "unavailable" });
  });
});

describe("accept in flight, expiry, Close and compensation (F-T-015-102)", () => {
  it("releases the overlay at the deadline before any reply, then a proven late success sends one end for A and leaves B alone", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    const acceptingGen = h.controller.snapshot().gen;
    h.clock.advance(60_000);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", overlay: false });
    expect(h.controller.snapshot().gen).toBeGreaterThan(acceptingGen);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
    const bSnapshot = h.controller.snapshot();
    expect(bSnapshot).toMatchObject({ phase: "incomingRinging", callId: CALL_B });
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.api.last("end").args).toEqual([CALL_ID]);
    expect(h.media.joins).toHaveLength(0);
    expect(h.controller.snapshot()).toEqual(bSnapshot);
  });

  it("expires at exactly the deadline when the timer is held and the reply arrives first", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.clock.skip(60_000);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.media.joins).toHaveLength(0);
  });

  it("declines after Close, then ends once for a proven abandoned success", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    await settle();
    expect(h.api.of("decline")).toHaveLength(1);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.media.joins).toHaveLength(0);
  });

  it.each([
    ["an unmarked replay", undefined],
    ["a losing marker", false],
  ])("never ends the winner's call for %s after Close", async (_name, marker) => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, marker));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("sends nothing for a terminal or mismatched reply to an abandoned accept", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, id: CALL_B, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("does not end a call whose accept reply was already applied", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot().phase).toBe("active");
    expect(h.api.of("end")).toHaveLength(0);
  });
});

describe("timers and terminal snapshots", () => {
  it("keeps only the deadline and poll timers of the live state and none after teardown", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    await settle();
    expect(h.clock.pendingTimers()).toBe(2); // the ring deadline and the 2 s poll
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  it("ignores a stale dismiss and keeps the newer terminal snapshot", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const ringGen = h.controller.snapshot().gen;
    h.clock.advance(60_000);
    h.controller.dismiss(ringGen);
    expect(h.controller.snapshot().phase).toBe("ended");
    h.controller.dismiss(h.controller.snapshot().gen);
    expect(h.controller.snapshot().phase).toBe("idle");
  });

  it("rings for a new call over an undismissed terminal snapshot", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.handleEvent(callEvent("call.cancelled"));
    expect(h.controller.snapshot().phase).toBe("ended");
    h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B })));
    expect(h.controller.snapshot()).toMatchObject({ phase: "incomingRinging", callId: CALL_B });
  });
});
