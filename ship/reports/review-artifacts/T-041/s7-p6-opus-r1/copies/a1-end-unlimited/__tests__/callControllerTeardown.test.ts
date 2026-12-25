import { CALL_B, CALL_ID, FRIEND, FRIENDSHIP, OTHER, blockEvent, callAt, callEvent, endedEvent, incoming, makeHarness, ringing, ringingOutgoing, settle, view, type Harness } from "../test-support/callFakes";

/** Caller path to `active`: accepted event, then the media join resolves. */
async function activeCall(h: Harness) {
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.media.joins.at(-1)!.resolve(h.media.handle());
  await settle();
  return h.controller.snapshot();
}

describe("joining and active", () => {
  it("enters active after the join resolves and hands the abort signal to the join", async () => {
    const h = makeHarness();
    const snapshot = await activeCall(h);
    expect(snapshot).toMatchObject({ phase: "active", callId: CALL_ID });
    expect(h.media.joins[0]!.signal.aborted).toBe(false);
  });

  it("aborts the join signal and releases a late join handle immediately when the call is retired first", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    const { gen } = h.controller.snapshot();
    h.controller.hangUp(gen, CALL_ID);
    expect(h.media.joins[0]!.signal.aborted).toBe(true);
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
    expect(h.controller.snapshot().phase).toBe("ended");
  });
});

describe("teardown robustness", () => {
  it("completes the teardown and still sends the remote action when the media release throws", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.media.joins[0]!.resolve({
      ...h.media.handle(),
      release: () => {
        throw new Error("native");
      },
    });
    await settle();
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    await settle();
    expect(h.controller.snapshot().phase).toBe("ended");
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("ignores a join failure that settles after the call was retired and another call started", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    const second = h.controller.snapshot();
    h.media.joins[0]!.reject(new Error("late"));
    await settle();
    expect(h.controller.snapshot()).toEqual(second);
    expect(h.api.of("end")).toHaveLength(1);
  });
});

describe("hang-up action by authoritative state (F-T-015 hang-up row)", () => {
  it("ends an accepted call, including during joining, after the local teardown started", async () => {
    const joining = makeHarness();
    await ringingOutgoing(joining);
    joining.controller.handleEvent(callEvent("call.accepted"));
    joining.controller.hangUp(joining.controller.snapshot().gen, CALL_ID);
    await settle();
    expect(joining.api.of("end")).toHaveLength(1);
    expect(joining.api.of("cancel")).toHaveLength(0);

    const active = makeHarness();
    const snapshot = await activeCall(active);
    active.controller.hangUp(snapshot.gen, CALL_ID);
    await settle();
    expect(active.api.of("end")).toHaveLength(1);
    expect(active.log.indexOf("media:release")).toBeGreaterThanOrEqual(0);
    expect(active.log.indexOf("media:release")).toBeLessThan(active.log.indexOf("api:end"));
  });

  it("bumps the generation synchronously and releases the overlay before any REST completes", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    h.controller.hangUp(before.gen, CALL_ID);
    expect(h.controller.snapshot().gen).toBeGreaterThan(before.gen);
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "hangup" });
    expect(h.api.last("end")).toBeDefined();
  });

  it("ignores a hang-up aimed at a stale generation", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    h.controller.hangUp(before.gen - 1, CALL_ID);
    expect(h.controller.snapshot().phase).toBe("active");
    h.controller.hangUp(before.gen, CALL_B);
    expect(h.controller.snapshot().phase).toBe("active");
  });
});

describe("terminal events end live media", () => {
  it("releases media once on call.ended during active and sends no remote action", async () => {
    const h = makeHarness();
    await activeCall(h);
    h.controller.handleEvent(endedEvent());
    h.controller.handleEvent(endedEvent());
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "ended" });
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("ignores call events for a retired call", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    h.controller.hangUp(before.gen, CALL_ID);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.controller.snapshot().phase).toBe("idle");
  });
});

describe("local failure teardown of an accepted call (F-T-015-303)", () => {
  it("sends one deduplicated end for the proven caller after the join fails", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.media.joins[0]!.reject(new Error("connect"));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(h.api.of("end")).toHaveLength(1);
    h.controller.handleEvent(endedEvent());
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("sends one end for a callee that proved ownership, after its join fails", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    h.media.joins[0]!.reject(new Error("connect"));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("sends no remote action when a ringing call expires locally", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.clock.advance(60_000);
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
    expect(h.api.of("cancel")).toHaveLength(0);
  });
});

describe("Block through the controller (F-T-015-110)", () => {
  it("stops capture and starts the disconnect before the Block request is made", async () => {
    const h = makeHarness();
    await activeCall(h);
    const result = h.controller.blockPeer(FRIEND);
    expect(h.log.indexOf("media:release")).toBeGreaterThanOrEqual(0);
    expect(h.log.indexOf("media:release")).toBeLessThan(h.log.indexOf("api:block"));
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    h.blocks[0]!.reject(new Error("offline"));
    await expect(result).resolves.toBe("failed");
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    expect(h.media.joins).toHaveLength(1);
  });

  it("leaves a call with a different peer alone but still sends the Block", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    const result = h.controller.blockPeer(OTHER);
    expect(h.controller.snapshot()).toEqual(before);
    h.blocks[0]!.resolve();
    await expect(result).resolves.toBe("ok");
  });

  it("tears down on a matching block.applied alone, without call.ended and without REST", async () => {
    const h = makeHarness();
    await activeCall(h);
    h.controller.handleEvent(blockEvent(FRIEND));
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("ignores block.applied for another account", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    h.controller.handleEvent(blockEvent(OTHER));
    expect(h.controller.snapshot()).toEqual(before);
  });

  it("tears down a pending start on block.applied and compensates a late create reply", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.handleEvent(blockEvent(FRIEND));
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.api.of("cancel")).toHaveLength(1);
    expect(h.media.joins).toHaveLength(0);
  });

  it("never lets a late Block reply for call A touch call B", async () => {
    const h = makeHarness();
    await activeCall(h);
    const result = h.controller.blockPeer(FRIEND);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { id: CALL_B, state: "accepted" })));
    await settle();
    const callB = h.controller.snapshot();
    expect(callB).toMatchObject({ phase: "joining", callId: CALL_B });
    h.blocks[0]!.resolve();
    await result;
    expect(h.controller.snapshot()).toEqual(callB);
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
  });
});

describe("session destruction", () => {
  it("releases media, sends nothing afterwards and ignores later input", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.destroy();
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.start(FRIENDSHIP, FRIEND);
    expect(h.api.requests.map((request) => request.op)).toEqual(["create"]);
    expect(h.controller.snapshot().phase).toBe("idle");
  });

  it("does not ring for an incoming call after destruction", () => {
    const h = makeHarness();
    h.controller.destroy();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    expect(h.controller.snapshot().phase).toBe("idle");
    expect(h.api.requests).toHaveLength(0);
  });

  it("stops live media at once and sends no end or Block afterwards", async () => {
    const h = makeHarness();
    const before = await activeCall(h);
    h.controller.destroy();
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
    h.controller.hangUp(before.gen, CALL_ID);
    const blocked = h.controller.blockPeer(FRIEND);
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
    expect(h.blocks).toHaveLength(0);
    await expect(blocked).resolves.toBe("failed");
  });
});
