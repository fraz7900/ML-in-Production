// F-T-041-1, round 2 form (PR #193). Copy to projects/yaarian/packages/shared/src/ and run with vitest.
// RED at 187a5253, GREEN at db8c7ce9. The round 1 form left out the other new fact in two cases, so it cannot pass a correct fix.
//
// PROJECT.md: accepting a practice request happens "in one transaction that rechecks eligibility", and the request's kind, caller
// and recipient are bound to the call. Design note section 3, row `practice`, column `accept`: "Same + ... bindingMatches (id, kind,
// caller, callee)", where "Same" is the request column (sharedPracticeLanguage, withinLimits, ...).
import { describe, expect, it } from "vitest";

import { callEligibility } from "./index.js";

const pair = {
  kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true,
};
const accept = { ...pair, actorIsRecipient: true, requestPending: true, requestExpired: false, eitherInLiveCall: false };
const full = { ...accept, requestBindingValid: true, languageShared: true };
const decide = (stage: string, facts: unknown) => {
  try {
    return callEligibility({ kind: "practice", stage, facts });
  } catch {
    return "threw: the accept stage has no such fact";
  }
};

describe("F-T-041-1: the accept stage rechecks what the request stage checked", () => {
  it("control: the request stage refuses a pair that shares no language", () => {
    const facts = { ...pair, languageShared: false, withinLimits: true, eitherInLiveCall: false };
    expect(decide("request", facts)).toEqual({ eligible: false, reason: "language_not_shared" });
  });

  it("never says yes without having been told about the language and the binding", () => {
    expect(decide("accept", accept)).not.toEqual({ eligible: true });
  });
  it("r2: with every required fact given, each of the two refuses alone", () => {
    expect(decide("accept", full)).toEqual({ eligible: true });
    expect(decide("accept", { ...full, languageShared: false })).toEqual({ eligible: false, reason: "language_not_shared" });
    expect(decide("accept", { ...full, requestBindingValid: false })).toEqual({ eligible: false, reason: "binding_invalid" });
  });
});
