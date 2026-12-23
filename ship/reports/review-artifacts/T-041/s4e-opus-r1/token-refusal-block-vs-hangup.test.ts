/**
 * F-T-041-781. The other person ends the call while this phone is still asking for its room token, and `call.ended` has not
 * arrived (a socket gap, or the reply overtakes it). A hang-up and a block must read the same.
 * The refusal codes are the ones the server's own test pins: backend.test.ts:705 (after a hang-up: not_accepted) and
 * backend.test.ts:713-715 (after a block: not_friends). Here the shared rule function produces them.
 * As a repo test: copy to apps/mobile/__tests__/.
 */
import { roomTokenEligibility } from "@yaarian/shared";

import { RoomTokenError } from "../../projects/yaarian/apps/mobile/src/calls/callApi";
import { callOverlayModel } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { callEvent, makeHarness, ringingOutgoing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";

const FRIENDS = {
  areFriends: true, mutualConsent: true, blockedEitherWay: false, callerDeclaredAdult: true, calleeDeclaredAdult: true,
  eitherSuspended: false, warmedUp: true, requesterIsParticipant: true,
};

/** What the token route answers: `roomTokenEligibility` over the facts after the transaction committed. */
function refusal(facts: Partial<typeof FRIENDS>) {
  const answer = roomTokenEligibility({ ...FRIENDS, ...facts, callState: "ended" });
  if (answer.eligible) throw new Error("must be refused");
  return answer.reason;
}

async function endTextAfter(code: ReturnType<typeof refusal>): Promise<string | undefined> {
  const h = makeHarness({ manualTokens: true });
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  await settle();
  const join = h.media.joins[0]!;
  void join.token().catch(join.reject);
  await settle();
  h.api.tokenRequests[0]!.reject(new RoomTokenError("http", 403, code));
  await settle();
  expect(h.controller.snapshot().phase).toBe("ended");
  return callOverlayModel(h.controller.snapshot(), { peerLabel: "Sana", acceptEnabled: true })?.status;
}

test("F-T-041-781: a block and a hang-up while we fetch the token end with the same text", async () => {
  const hangUp = refusal({});
  const block = refusal({ areFriends: false, blockedEitherWay: true, mutualConsent: false }); // safety/routes.ts:47-54
  expect([hangUp, block]).toEqual(["not_accepted", "not_friends"]);
  expect(await endTextAfter(block)).toBe(await endTextAfter(hangUp));
});
