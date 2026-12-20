import { CALL_ID, FRIEND, FRIENDSHIP, apiError, callAt, callEvent, incoming, makeHarness, ringing, settle, view } from "../test-support/callFakes";

/** T-015 phase 2 fix pass, slice 2c (F-T-015-701, 702, 703, 714): behaviour beyond the reviewer's reproductions. */

async function overflowing(state: "ringing" | "accepted" = "accepted") {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  for (const letter of "EFGHIJKLM") h.controller.handleEvent(callEvent("call.expired", "call_" + letter.repeat(22)));
  const call = callAt(h.clock);
  h.api.last("create").resolve(view({ ...call, state }));
  await settle();
  return { h, call };
}

describe("701 reads belong to their generation", () => {
  test("a read started in one phase is aborted and unlisted when the slot moves on", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.controller.refresh();
    const first = h.api.last("get");
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(first.signal?.aborted).toBe(true);
    first.resolve(view(callAt(h.clock, { state: "cancelled" })));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
  });

  test("an accepting read does not outlive the accept that was consumed by a positive reply", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.accept(h.controller.snapshot().gen, call.id);
    h.controller.refresh();
    const read = h.api.last("get");
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(read.signal?.aborted).toBe(true);
  });

  test("a new generation starts its own poll cadence two seconds after entry", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.clock.advance(1_999);
    expect(h.api.of("get")).toHaveLength(0);
    h.clock.advance(1);
    expect(h.api.of("get")).toHaveLength(1);
  });
});

describe("702 overflow keeps its verification requirement and the accepted hang-up author", () => {
  test("the verification read answering accepted joins once", async () => {
    const { h, call } = await overflowing();
    h.api.last("get").resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.media.joins).toHaveLength(1);
  });

  test("a verification read answering terminal ends the slot with that reason and never joins", async () => {
    const { h, call } = await overflowing();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.api.last("get").resolve(view({ ...call, state: "cancelled" }));
    await settle();
    expect(h.controller.snapshot().endedReason).toBe("cancelled");
    expect(h.media.joins).toHaveLength(0);
  });

  test("once a read verified a ringing call, a later accepted hint joins as usual", async () => {
    const { h, call } = await overflowing("ringing");
    h.api.last("get").resolve(view({ ...call, state: "ringing" }));
    await settle();
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.media.joins).toHaveLength(1);
  });

  test("a hint seen while verifying makes hang-up an end, not a cancel", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    for (const letter of "EFGHIJKLM") h.controller.handleEvent(callEvent("call.expired", "call_" + letter.repeat(22)));
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.media.joins).toHaveLength(0);
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.api.of("cancel")).toHaveLength(0);
  });

  test("a ringing caller without any acceptance evidence still sends cancel", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(h.api.of("cancel")).toHaveLength(1);
    expect(h.api.of("end")).toHaveLength(0);
  });
});

describe("703 the bound deadline is rechecked after publishing the bound slot", () => {
  test("an accepted create reply does not join when a subscriber consumes the last millisecond", async () => {
    const h = makeHarness();
    h.controller.subscribe((s) => {
      if (s.phase === "outgoingRinging") h.clock.skip(1);
    });
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { state: "accepted" }, 1)));
    await settle();
    expect(h.controller.snapshot().endedReason).toBe("expired");
    expect(h.media.joins).toHaveLength(0);
  });

  test("with a millisecond to spare the buffered acceptance still joins", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.api.last("create").resolve(view(callAt(h.clock, {}, 5)));
    await settle();
    expect(h.media.joins).toHaveLength(1);
  });
});

describe("714 a late create cancel is corrected like any retired cancel", () => {
  async function lateCancel() {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.controller.hangUp(h.controller.snapshot().gen, null);
    const call = callAt(h.clock);
    h.api.last("create").resolve(view(call));
    await settle();
    return { h, call };
  }

  test("a cancel that succeeds causes no corrective read", async () => {
    const { h } = await lateCancel();
    h.api.last("cancel").resolve(view(callAt(h.clock, { state: "cancelled" })));
    await settle();
    expect(h.api.of("get")).toHaveLength(0);
  });

  test("a conflict followed by a still-ringing read sends no end", async () => {
    const { h, call } = await lateCancel();
    h.api.last("cancel").reject(apiError("conflict", 409));
    await settle();
    h.api.last("get").resolve(view(call));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  test("the corrective read of a late create is one read and one end even if repeated evidence arrives", async () => {
    const { h, call } = await lateCancel();
    h.api.last("cancel").reject(apiError("conflict", 409));
    await settle();
    h.api.last("get").resolve(view({ ...call, state: "accepted" }));
    await settle();
    h.controller.refresh();
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.api.of("get")).toHaveLength(1);
    expect(h.api.of("end")).toHaveLength(1);
  });
});
