// Copy to apps/mobile/__tests__ and run Jest --runInBand p2b-astra-repro.
import { CALL_B, CALL_ID, FRIEND, FRIENDSHIP, OTHER, OTHER_FRIENDSHIP, acceptingCall, apiError,
  callAt, callEvent, incoming, makeHarness, ringing, ringingOutgoing, settle, view } from "../test-support/callFakes";

describe("F-T-015-501 delayed UI when a deadline has elapsed", () => {
  it("expires before dispatching Accept at equality", () => {
    const h = makeHarness({ acceptEnabled: true });
    h.controller.handleEvent(ringing(incoming(h.clock)));
    const { gen } = h.controller.snapshot();
    h.clock.skip(60_000);
    h.controller.accept(gen, CALL_ID);
    expect([h.controller.snapshot().endedReason, h.controller.snapshot().overlay, h.api.of("accept").length])
      .toEqual(["expired", false, 0]);
  });

  it("expires before a ringing caller can cancel", async () => {
    const h = makeHarness();
    const { snapshot } = await ringingOutgoing(h);
    h.clock.skip(60_000);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    expect([h.controller.snapshot().endedReason, h.controller.snapshot().overlay, h.api.of("cancel").length])
      .toEqual(["expired", false, 0]);
  });
});

it("F-T-015-502 expires before applying a create failure at 10 s", async () => {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  h.clock.skip(10_000);
  h.api.last("create").reject(apiError("network", 0));
  await settle();
  expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired", overlay: false });
});

describe("F-T-015-503 synchronous observer invalidation during move", () => {
  it("cannot use A's accepted creation to join incoming B with Accept off", async () => {
    const h = makeHarness({ acceptEnabled: false });
    h.controller.subscribe(s => {
      if (s.phase !== "outgoingRinging") return;
      h.controller.hangUp(s.gen, s.callId);
      h.controller.handleEvent(ringing(incoming(h.clock, { id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP })));
    });
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { state: "accepted" })));
    await settle();
    expect([h.controller.snapshot().phase, h.media.joins.map(j => j.callId)]).toEqual(["incomingRinging", []]);
  });

  it("never transfers A's accept intent to B", async () => {
    const h = makeHarness({ acceptEnabled: true });
    const b = incoming(h.clock, { id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP });
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.subscribe(s => {
      if (s.phase !== "accepting") return;
      h.controller.hangUp(s.gen, s.callId);
      h.controller.handleEvent(ringing(b));
    });
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    const posts = h.api.of("accept");
    for (const post of posts) {
      if (post.args[0] === CALL_B) post.resolve(view({ ...b, state: "accepted" }, true));
    }
    await settle();
    expect({ accepts: posts.map(p => p.args[0]), joins: h.media.joins.map(j => j.callId), phase: h.controller.snapshot().phase })
      .toEqual({ accepts: [], joins: [], phase: "incomingRinging" });
  });

  it("does not join after a synchronous Close on the joining notification", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.subscribe(s => {
      if (s.phase === "joining") h.controller.hangUp(s.gen, s.callId);
    });
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.media.joins).toHaveLength(0);
  });
});

describe("F-T-015-504 teardown must invalidate before callbacks", () => {
  it("does not expose a live generation to an abort listener or send two ends", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    const joining = h.controller.snapshot();
    h.media.joins[0]!.signal.addEventListener("abort", () => h.controller.hangUp(joining.gen, CALL_ID));
    h.controller.hangUp(joining.gen, CALL_ID);
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("refuses dispatch from the terminal notification during destruction", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.subscribe(s => {
      if (s.phase === "ended") h.controller.start(FRIENDSHIP, FRIEND);
    });
    h.controller.destroy();
    expect(h.api.of("create")).toHaveLength(0);
  });
});

it("F-T-015-505 declines a busy ring once throughout its window", () => {
  const h = makeHarness();
  h.controller.handleEvent(ringing(incoming(h.clock)));
  const busy = Array.from({ length: 33 }, (_, n) => ringing(incoming(h.clock, {
    id: "call_" + String(n).padStart(22, "0"),
    caller: "acct_" + String(n).padStart(22, "0"),
    friendshipId: "fshp_" + String(n).padStart(22, "0"),
  })));
  for (const event of busy) h.controller.handleEvent(event);
  expect(h.api.of("decline")).toHaveLength(33);
  h.controller.handleEvent(busy[0]!);
  expect(h.api.of("decline")).toHaveLength(33);
});

describe("F-T-015-506 controls for surviving mutations", () => {
  it("releases A's late join while B is also joining", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    await ringingOutgoing(h, { id: CALL_B });
    h.controller.handleEvent(callEvent("call.accepted", CALL_B));
    const b = h.controller.snapshot();
    expect(b.phase).toBe("joining");
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot()).toEqual(b);
    expect(h.media.releases).toEqual([CALL_ID + "#0"]);
  });

  it("keeps intent pending across a bare accepted hint", async () => {
    const h = makeHarness();
    await acceptingCall(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(h.media.joins).toHaveLength(0);
  });

  it("expires before applying a definitive accept refusal", async () => {
    const h = makeHarness();
    await acceptingCall(h);
    h.clock.skip(60_000);
    h.api.last("accept").reject(apiError("blocked", 409));
    await settle();
    expect(h.controller.snapshot().endedReason).toBe("expired");
  });
});
