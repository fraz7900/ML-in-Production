import { RoomTokenError } from "../src/calls/callApi";
import { TOKEN_BUDGET_MS, createTokenProvider } from "../src/calls/tokenProvider";
import { CALL_ID, FakeClock, callEvent, makeHarness, ringingOutgoing, settle, validToken } from "../test-support/callFakes";

/** T-015 phase 2 fix pass, slice 2c.2 (F-T-015-704, 709): behaviour beyond the reviewer's reproductions. */

function overdueProvider(clock: FakeClock, respondAfterMs: number) {
  return createTokenProvider({
    callId: CALL_ID,
    now: clock.now,
    setTimer: clock.setTimer,
    signal: new AbortController().signal,
    fetchToken: async () => {
      clock.skip(respondAfterMs); // the response is only processed after this much time went by, with no timer fired
      return validToken(clock.now());
    },
  });
}

describe("704 the token deadline also bounds a successful response", () => {
  test("a response processed one millisecond before the budget ends is accepted", async () => {
    const clock = new FakeClock();
    const token = await overdueProvider(clock, TOKEN_BUDGET_MS - 1)();
    expect(token.token).toBe("jwt-fake");
  });

  test("a response processed exactly at the budget is refused like a request not yet sent", async () => {
    const clock = new FakeClock();
    await expect(overdueProvider(clock, TOKEN_BUDGET_MS)().then(() => "success", (e: { reason: string }) => e.reason)).resolves.toBe("connection_error");
  });

  test("an overdue successful response is not retried and the failure is shared by later asks", async () => {
    const clock = new FakeClock();
    let requests = 0;
    const provider = createTokenProvider({
      callId: CALL_ID,
      now: clock.now,
      setTimer: clock.setTimer,
      signal: new AbortController().signal,
      fetchToken: async () => {
        requests += 1;
        clock.skip(TOKEN_BUDGET_MS + 1);
        return validToken(clock.now());
      },
    });
    const first = provider().then(() => "success", (e: { reason: string }) => e.reason);
    const second = provider().then(() => "success", (e: { reason: string }) => e.reason);
    await expect(Promise.all([first, second])).resolves.toEqual(["connection_error", "connection_error"]);
    expect(requests).toBe(1);
  });

  test("an overdue transient failure still ends in the fixed failure", async () => {
    const clock = new FakeClock();
    const provider = createTokenProvider({
      callId: CALL_ID,
      now: clock.now,
      setTimer: clock.setTimer,
      signal: new AbortController().signal,
      fetchToken: async () => {
        clock.skip(TOKEN_BUDGET_MS + 1);
        throw new RoomTokenError("network");
      },
    });
    await expect(provider().then(() => "success", (e: { reason: string }) => e.reason)).resolves.toBe("connection_error");
  });
});

describe("709 a disconnected handoff never shows an active call", () => {
  test("the handle is released once, one end is sent, no listener stays, and the phases skip active", async () => {
    const h = makeHarness();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    const handle = h.media.handle({ roomConnected: false, peerPresent: true, publication: null });
    h.media.joins[0]!.resolve(handle);
    await settle();
    expect(phases).not.toContain("active");
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "connection_error" });
    expect(handle.released).toBe(1);
    expect(handle.listenerCount()).toBe(0);
    expect(h.api.of("end")).toHaveLength(1);
  });

  test("a connected handoff still publishes active exactly once", async () => {
    const h = makeHarness();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    expect(phases.filter((phase) => phase === "active")).toHaveLength(1);
  });

  test("a state read that throws during the handoff counts as disconnected and never shows active", async () => {
    const h = makeHarness();
    const phases: string[] = [];
    h.controller.subscribe((s) => phases.push(s.phase));
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    const handle = h.media.handle();
    handle.throwOnState = true;
    h.media.joins[0]!.resolve(handle);
    await settle();
    expect(phases).not.toContain("active");
    expect(handle.released).toBe(1);
  });
});
