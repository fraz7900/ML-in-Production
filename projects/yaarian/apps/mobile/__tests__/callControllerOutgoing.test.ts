import { ApiError } from "../src/api/errors";
import {
  CALL_ID,
  FRIEND,
  FRIENDSHIP,
  ME,
  OTHER,
  OTHER_FRIENDSHIP,
  callAt,
  callEvent,
  endedEvent,
  iso,
  makeHarness,
  ringingOutgoing,
  settle,
  view,
} from "../test-support/callFakes";

describe("outgoing start", () => {
  it("reserves the peer, sends one create and shows no call id yet", () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    expect(h.controller.snapshot()).toMatchObject({ phase: "outgoingStarting", callId: null, role: "caller", peerId: FRIEND, friendshipId: FRIENDSHIP });
    expect(h.api.of("create")).toHaveLength(1);
    h.controller.start(FRIENDSHIP, FRIEND);
    expect(h.api.of("create")).toHaveLength(1);
  });

  it("binds the id and the SERVER deadline from a timely matching ringing reply", async () => {
    const h = makeHarness();
    const { call, snapshot } = await ringingOutgoing(h, { ringExpiresAt: iso(h.clock.now() + 90_000) });
    expect(snapshot).toMatchObject({ phase: "outgoingRinging", callId: CALL_ID, ringExpiresAtMs: Date.parse(call.ringExpiresAt) });
    h.clock.advance(89_999);
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    h.clock.advance(1);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", overlay: false });
  });

  it("goes straight to joining on an accepted creation reply", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { state: "accepted" })));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
  });

  it("ends with the authoritative reason on a terminal creation reply, without an action", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { state: "declined" })));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "declined" });
    expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
  });

  const mismatches: readonly [string, Record<string, string>][] = [
    ["another callee", { callee: OTHER }],
    ["another caller", { caller: OTHER }],
    ["swapped roles", { caller: FRIEND, callee: ME }],
    ["another friendship", { friendshipId: OTHER_FRIENDSHIP }],
  ];
  it.each(mismatches)("tears down on a creation reply with %s and sends no action", async (_name, overrides) => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, overrides)));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "mismatch" });
    expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
    expect(h.media.joins).toHaveLength(0);
  });

  it("ends with the failure reason on a refused create and keeps the failure fixed-code", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").reject(new ApiError("receiving_off", 409));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "receiving_off" });
  });
});

describe("the 10 s start deadline and late create replies (F-T-015-109)", () => {
  it("expires after 10 s and cancels a late matching ringing reply once", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.clock.advance(9_999);
    expect(h.controller.snapshot().phase).toBe("outgoingStarting");
    h.clock.advance(1);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", overlay: false });
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.api.of("cancel")).toHaveLength(1);
    expect(h.api.last("cancel").args).toEqual([CALL_ID]);
    expect(h.media.joins).toHaveLength(0);
  });

  it("ends a late accepted reply and ignores terminal, mismatched and failed replies", async () => {
    const accepted = makeHarness();
    accepted.controller.start(FRIENDSHIP, FRIEND);
    accepted.clock.advance(10_000);
    accepted.api.last("create").resolve(view(callAt(accepted.clock, { state: "accepted" })));
    await settle();
    expect(accepted.api.of("end")).toHaveLength(1);
    expect(accepted.media.joins).toHaveLength(0);

    for (const reply of [view(callAt(accepted.clock, { state: "cancelled" })), view(callAt(accepted.clock, { callee: OTHER }))]) {
      const h = makeHarness();
      h.controller.start(FRIENDSHIP, FRIEND);
      h.clock.advance(10_000);
      h.api.last("create").resolve(reply);
      await settle();
      expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
    }
    const failed = makeHarness();
    failed.controller.start(FRIENDSHIP, FRIEND);
    failed.clock.advance(10_000);
    failed.api.last("create").reject(new ApiError("network", 0));
    await settle();
    expect(failed.api.requests.map((request) => request.op)).toEqual(["create"]);
  });

  it("treats a reply that arrives with the timer held past 10 s as expired, even with a later server deadline", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.clock.skip(10_000);
    h.api.last("create").resolve(view(callAt(h.clock, {}, 120_000)));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.api.of("cancel")).toHaveLength(1);
  });

  it("cancels a late reply after Close during start, and never sends a call action before an id exists", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    const { gen } = h.controller.snapshot();
    h.controller.hangUp(gen, null);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "cancelled" });
    expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.api.of("cancel")).toHaveLength(1);
  });

  it("ignores a stale null-id intent aimed at the next call", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    const staleGen = h.controller.snapshot().gen;
    h.controller.hangUp(staleGen, null);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    const second = h.controller.snapshot();
    h.controller.hangUp(staleGen, null);
    expect(h.controller.snapshot()).toEqual(second);
  });

  it("starts a fresh call over an undismissed terminal snapshot", () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.clock.advance(10_000);
    expect(h.controller.snapshot().phase).toBe("ended");
    h.controller.start(FRIENDSHIP, FRIEND);
    expect(h.controller.snapshot().phase).toBe("outgoingStarting");
  });
});

describe("outgoing ringing", () => {
  it("joins on the matching call.accepted event and ignores one for another id", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted", "call_EEEEEEEEEEEEEEEEEEEEEE"));
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
  });

  it.each([
    ["call.declined", "declined"],
    ["call.expired", "expired"],
    ["call.cancelled", "cancelled"],
  ] as const)("ends with the reason from %s", async (type, reason) => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent(type));
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: reason });
  });

  it("cancels (not ends) when the ringing caller hangs up", async () => {
    const h = makeHarness();
    const { snapshot } = await ringingOutgoing(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    await settle();
    expect(h.api.of("cancel")).toHaveLength(1);
    expect(h.api.of("end")).toHaveLength(0);
    expect(h.controller.snapshot().phase).toBe("ended");
  });

  it("expires locally at equality before applying an acceptance", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.clock.skip(60_000);
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.media.joins).toHaveLength(0);
  });

  it("ignores call.ended for another id and applies it for the current one", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(endedEvent("call_EEEEEEEEEEEEEEEEEEEEEE"));
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    h.controller.handleEvent(endedEvent());
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "ended" });
  });
});

describe("a timely reply that carries an already past server deadline", () => {
  it("ends expired without binding and without any remote action", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { createdAt: iso(h.clock.now() - 60_000), ringExpiresAt: iso(h.clock.now()) })));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", callId: null });
    expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
  });
});

describe("a stale create settling while the next attempt is starting", () => {
  it("compensates the old reply and never binds it to the new attempt", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.hangUp(h.controller.snapshot().gen, null);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    const second = h.controller.snapshot();
    h.api.of("create")[0]!.resolve(view(callAt(h.clock, { id: "call_EEEEEEEEEEEEEEEEEEEEEE" })));
    await settle();
    expect(h.controller.snapshot()).toEqual(second);
    expect(h.api.of("cancel")).toHaveLength(1);
    expect(h.api.last("cancel").args).toEqual(["call_EEEEEEEEEEEEEEEEEEEEEE"]);
  });

  it("ignores the old attempt's failure", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.hangUp(h.controller.snapshot().gen, null);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    const second = h.controller.snapshot();
    h.api.of("create")[0]!.reject(new ApiError("receiving_off", 409));
    await settle();
    expect(h.controller.snapshot()).toEqual(second);
  });
});
