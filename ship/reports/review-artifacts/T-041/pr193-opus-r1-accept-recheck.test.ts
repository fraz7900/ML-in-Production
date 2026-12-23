// F-T-041-1 (PR #193, head 187a5253). Copy to projects/yaarian/packages/shared/src/ and run with vitest. RED at that head.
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

  it("refuses when the pair no longer shares the language", () => {
    expect(decide("accept", { ...accept, languageShared: false })).toEqual({ eligible: false, reason: "language_not_shared" });
  });

  it("refuses when the stored request is of another kind or for another pair", () => {
    expect(decide("accept", { ...accept, requestBindingValid: false })).toEqual({ eligible: false, reason: "binding_invalid" });
  });

  it("never says yes without having been told about the language and the binding", () => {
    // At 187a5253 this is `{ eligible: true }`: a server cannot learn from the rule that it skipped them.
    expect(decide("accept", accept)).not.toEqual({ eligible: true });
  });
});
