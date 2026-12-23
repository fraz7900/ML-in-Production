import { CALL_B, FRIEND, FRIENDSHIP, callEvent, endedEvent, incoming, makeHarness, ringing, ringingOutgoing, settle } from "../test-support/callFakes";

/** T-015 phase 2 round-2 fix pass, slice 2c.2 (F-T-015-724): behaviour beyond the reviewer's reproduction. */

async function disconnectedHandoff(onRelease: (h: ReturnType<typeof makeHarness>, seen: { phase: string; callId: string | null }[]) => void) {
  const h = makeHarness();
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  const seen: { phase: string; callId: string | null }[] = [];
  const failed = h.media.handle({ roomConnected: false, peerPresent: true, publication: null });
  const release = failed.release;
  failed.release = () => {
    release();
    seen.push({ phase: h.controller.snapshot().phase, callId: h.controller.snapshot().callId });
    onRelease(h, seen);
  };
  h.media.joins[0]!.resolve(failed);
  await settle();
  return { h, failed, seen };
}

describe("724 the failed call is retired before its handle is released", () => {
  test("when the handle is released the failed call is already ended", async () => {
    const { seen } = await disconnectedHandoff(() => undefined);
    expect(seen).toEqual([{ phase: "ended", callId: expect.any(String) }]);
  });

  test("a call the user starts from inside the release callback survives", async () => {
    const { h } = await disconnectedHandoff((harness) => harness.controller.start(FRIENDSHIP, FRIEND));
    expect(h.controller.snapshot().phase).toBe("outgoingStarting");
    expect(h.api.of("create")).toHaveLength(2);
  });

  test("a replacement ring delivered during the release is shown, and the failed call still sent exactly one end", async () => {
    const { h } = await disconnectedHandoff((harness) => {
      harness.controller.handleEvent(endedEvent());
      harness.controller.handleEvent(ringing(incoming(harness.clock, { id: CALL_B })));
    });
    expect(h.controller.snapshot()).toMatchObject({ callId: CALL_B, phase: "incomingRinging" });
    expect(h.api.of("end")).toHaveLength(1);
  });

  test("a handle whose release throws still ends the call once and leaves it ended", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    const failed = h.media.handle({ roomConnected: false, peerPresent: true, publication: null });
    failed.release = () => {
      throw new Error("native");
    };
    h.media.joins[0]!.resolve(failed);
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(h.api.of("end")).toHaveLength(1);
  });
});
