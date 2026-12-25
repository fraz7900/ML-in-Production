import { createTokenProvider } from "../src/calls/tokenProvider";
import { CALL_ID, FakeClock, validToken } from "../test-support/callFakes";
import { makeHarness, ringingOutgoing, callEvent, settle } from "../test-support/callFakes";

test("704 A successful token response after the budget cannot beat a delayed timer", async () => {
  const clock = new FakeClock();
  const provider = createTokenProvider({
    callId: CALL_ID, now: clock.now, setTimer: clock.setTimer, signal: new AbortController().signal,
    fetchToken: async () => validToken(clock.now()),
  });
  const pending = provider();
  clock.skip(10001);
  await expect(pending.then(() => "success", e => e.reason)).resolves.toBe("connection_error");
});

test("709 A disconnected handoff never publishes active", async () => {
  const h = makeHarness();
  const phases: string[] = [];
  h.controller.subscribe(s => phases.push(s.phase));
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  h.media.joins[0]!.resolve(h.media.handle({ roomConnected: false, peerPresent: true, publication: null }));
  await settle();
  expect(h.controller.snapshot().phase).toBe("ended");
  expect(phases).not.toContain("active");
});
