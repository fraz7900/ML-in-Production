import { callEligibility } from "../../projects/yaarian/packages/shared/dist/index.js";
const pair = { kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false, callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true };
const run = { ...pair, requesterIsParticipant: true, requestBindingValid: true, callAccepted: true, pastDeadline: false };
const good = {
  request: { ...pair, languageShared: true, withinLimits: true, eitherInLiveCall: false },
  accept: { ...pair, actorIsRecipient: true, requestPending: true, requestExpired: false, requestBindingValid: true, languageShared: true, withinLimits: true, eitherInLiveCall: false },
  token: { ...run, sessionAllowed: true }, join: { ...run, identityBound: true, roomCurrent: true },
};
let n = 0, wrong = 0;
for (const [stage, g] of Object.entries(good)) {
  const keys = Object.keys(g);
  for (let bits = 0; bits < 2 ** keys.length; bits++, n++) {
    const facts = Object.fromEntries(keys.map((k, i) => [k, Boolean(bits & (1 << i))]));
    if (callEligibility({ kind: "practice", stage, facts }).eligible !== keys.every((k) => facts[k] === g[k])) wrong++;
  }
}
console.log("vectors", n, "wrong", wrong);
