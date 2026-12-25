import { CALL_ID, FRIEND, FRIENDSHIP, callAt, callEvent, incoming, makeHarness, ringing, settle, view } from "../test-support/callFakes";

/** T-015 phase 2 round-2 fix pass, slice 2c (F-T-015-721, 725): behaviour beyond the reviewer's tests. */

describe("721 a synchronous reentry while a GET is cancelled wins over the transition that cancelled it", () => {
  test("a hang-up from the abort listener defeats Accept: one decline, no accept, one ended phase", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.refresh();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    const ringingGen = h.controller.snapshot().gen;
    h.api.last("get").signal!.addEventListener("abort", () => h.controller.hangUp(ringingGen, CALL_ID));
    h.controller.accept(ringingGen, CALL_ID);
    expect(phases).toEqual(["ended"]);
    expect(h.api.of("accept")).toHaveLength(0);
    expect(h.api.of("decline")).toHaveLength(1);
    expect(h.controller.snapshot().endedReason).toBe("declined");
  });

  test("a Block from the abort listener defeats the join of an accepted hint", async () => {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    h.api.last("create").resolve(view(callAt(h.clock)));
    await settle();
    h.controller.refresh();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    h.api.last("get").signal!.addEventListener("abort", () => {
      void h.controller.blockPeer(FRIEND);
    });
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(phases).toEqual(["ended"]);
    expect(h.media.joins).toHaveLength(0);
    expect(h.controller.snapshot().endedReason).toBe("blocked");
  });

  test("without any reentry the transition is unchanged: one accepting phase and one accept", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.refresh();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    h.controller.accept(h.controller.snapshot().gen, CALL_ID);
    expect(phases).toEqual(["accepting"]);
    expect(h.api.of("accept")).toHaveLength(1);
  });
});

describe("725 a stale ringing verification reply never settles known acceptance", () => {
  async function overflowedAccepted() {
    const h = makeHarness();
    h.controller.start(FRIENDSHIP, FRIEND);
    for (const letter of "EFGHIJKLM") h.controller.handleEvent(callEvent("call.expired", "call_" + letter.repeat(22)));
    const call = callAt(h.clock);
    h.api.last("create").resolve(view({ ...call, state: "accepted" }));
    await settle();
    return { h, call };
  }

  test("an accepted create followed by a stale ringing read still waits for an accepted read", async () => {
    const { h, call } = await overflowedAccepted();
    h.api.last("get").resolve(view(call));
    await settle();
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(h.media.joins).toHaveLength(0);
    h.api.last("get").resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.media.joins).toHaveLength(1);
  });

  test("a stale ringing read keeps hang-up an end", async () => {
    const { h, call } = await overflowedAccepted();
    h.api.last("get").resolve(view(call));
    await settle();
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(h.api.of("end")).toHaveLength(1);
    expect(h.api.of("cancel")).toHaveLength(0);
  });
});
