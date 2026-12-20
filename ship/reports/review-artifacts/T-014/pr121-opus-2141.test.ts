// F-T-014-2141 (MINOR, Opus second review of PR #121 at 3bb8a20). Place under apps/mobile/__tests__/ to run.
// The "race" test (callControllerAcceptMarker.test.ts:92-102) resolves `gets(h).at(-1)` a second time, but the accepted
// hint in `accepting` only calls `reads.trigger()`, which is coalesced into the GET already in flight (CallReads.trigger).
// So no second read exists: line 98 re-resolves the already-settled first GET and is a no-op.
// Separately (F-T-014-2142), `tokenCalls` in the controller harness only ever records the test's own `join.token()`
// call made in `finishJoin`: FakeMedia never asks for credentials, so `tokenCalls` equals [CALL_ID] even if the
// controller itself never fetched a token.
import { ApiError } from "../src/api/errors";
import { CALL_ID, acceptingCall, callEvent, makeHarness, settle, view } from "../test-support/callFakes";

test("F-T-014-2141: the accepted hint while accepting adds no second GET", async () => {
  const h = makeHarness();
  const { call } = await acceptingCall(h);
  h.api.last("accept").reject(new ApiError("network", 0));
  await settle();
  h.controller.handleEvent(callEvent("call.accepted"));
  expect(h.api.of("get")).toHaveLength(1); // coalesced: the "racing" second read never exists
  h.api.of("get")[0]!.resolve(view({ ...call, state: "accepted" }, true));
  await settle();
  expect(h.api.of("get")).toHaveLength(1); // at(-1) on line 98 is this same, already-settled request
  expect(h.media.joins).toHaveLength(1);
});

test("F-T-014-2142: the harness records no token request until the test itself calls join.token()", async () => {
  const h = makeHarness();
  const { call } = await acceptingCall(h);
  h.api.last("accept").reject(new ApiError("network", 0));
  await settle();
  h.api.of("get")[0]!.resolve(view({ ...call, state: "accepted" }, true));
  await settle();
  expect(h.media.joins).toHaveLength(1);
  expect(h.api.tokenCalls).toEqual([]); // the controller made no token request of its own
  await h.media.joins[0]!.token();
  expect(h.api.tokenCalls).toEqual([CALL_ID]); // the one recorded request is the test's own
});
