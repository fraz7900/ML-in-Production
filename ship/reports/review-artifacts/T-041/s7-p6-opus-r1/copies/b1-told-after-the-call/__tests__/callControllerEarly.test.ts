import { CALL_ID, FRIEND, FRIENDSHIP, callAt, callEvent, endedEvent, makeHarness, settle, view } from "../test-support/callFakes";

const idOf = (letter: string): string => `call_${letter.repeat(22)}`;

function starting() {
  const h = makeHarness();
  h.controller.start(FRIENDSHIP, FRIEND);
  return h;
}

describe("early call events while the create is in flight (F-T-015-109)", () => {
  it("advances a still-live outgoing slot from an early matching accepted event", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
    expect(h.api.of("get")).toHaveLength(0);
  });

  it("applies an early terminal event for the bound id and never joins", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.declined"));
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "declined" });
    expect(h.media.joins).toHaveLength(0);
  });

  it("lets a terminal event win over an accepted one regardless of arrival order", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.handleEvent(endedEvent());
    h.api.last("create").resolve(view(callAt(h.clock, { state: "accepted" })));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "ended" });
    expect(h.media.joins).toHaveLength(0);
  });

  it("ignores buffered events for another call id", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.accepted", idOf("E")));
    h.controller.handleEvent(callEvent("call.cancelled", idOf("F")));
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    expect(h.media.joins).toHaveLength(0);
  });

  it("coalesces duplicates so a burst of repeats does not overflow the buffer", async () => {
    const h = starting();
    for (let index = 0; index < 30; index += 1) h.controller.handleEvent(callEvent("call.accepted"));
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.api.of("get")).toHaveLength(0);
  });

  it("on overflow binds ringing, reads at once and joins only after the read confirms acceptance", async () => {
    const h = starting();
    "ABCDEFGHI".split("").forEach((letter) => h.controller.handleEvent(callEvent("call.accepted", idOf(letter))));
    h.controller.handleEvent(callEvent("call.accepted"));
    const call = callAt(h.clock);
    h.api.last("create").resolve(view(call));
    await settle();
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("get")).toHaveLength(1);
    h.api.of("get")[0]!.resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
  });

  it("on overflow with an accepted creation reply still verifies by read before joining", async () => {
    const h = starting();
    "ABCEFGHIJ".split("").forEach((letter) => h.controller.handleEvent(callEvent("call.expired", idOf(letter))));
    const call = callAt(h.clock, { state: "accepted" });
    h.api.last("create").resolve(view(call));
    await settle();
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("get")).toHaveLength(1);
    h.api.of("get")[0]!.resolve(view(call));
    await settle();
    expect(h.media.joins).toHaveLength(1);
  });

  it("never consumes the buffer of an expired attempt", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.clock.advance(10_000);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("cancel")).toHaveLength(1);
  });

  it("does not leak a previous attempt's buffer into the next attempt", async () => {
    const h = starting();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.hangUp(h.controller.snapshot().gen, null);
    h.controller.dismiss(h.controller.snapshot().gen);
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock, { id: CALL_ID })));
    await settle();
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    expect(h.media.joins).toHaveLength(0);
  });
});
