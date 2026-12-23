// Revision 2, section 8 step 4 and section 9 step 6, on the real rule (HEAD of this worktree; see the diff to 68b7f3b3).
// Usage, from the worktree: projects/yaarian/node_modules/.bin/tsx data/t041-s6-design-opus-r2/probe-two-questions.ts
import { callEligibility } from "../../projects/yaarian/packages/shared/src/talk.ts";

const good = {
  kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true,
  languageShared: true, withinLimits: true, eitherInLiveCall: false,
};
type Facts = typeof good;
type Key = keyof Facts;
const hidden: readonly Key[] = ["eitherRestricted", "bothEmailConfirmed", "withinLimits", "eitherInLiveCall"];
const keys = Object.keys(good) as Key[];
const ask = (facts: Facts) => callEligibility({ kind: "practice", stage: "request", facts });

// otherReachable does not exist yet: it is asked beside the rule, as a seen fact.
const two = (facts: Facts, reachable: boolean, serverHidden: boolean): string => {
  const masked = { ...facts, ...Object.fromEntries(hidden.map((key) => [key, good[key]])) } as Facts;
  if (!reachable || !ask(masked).eligible) return "409";
  return !ask(facts).eligible || serverHidden ? "held" : "shown";
};
const OLD_HELD = new Set(["busy", "restricted", "email_not_confirmed", "over_limit"]);
const rev1 = (facts: Facts): string => {
  const decision = ask(facts);
  if (decision.eligible) return "shown";
  return OLD_HELD.has(decision.reason) ? "held" : "409";
};

let combinations = 0; let wrong = 0; let oldWrong = 0;
for (let bits = 0; bits < 2 ** keys.length; bits++) {
  const facts = Object.fromEntries(keys.map((key, i) => [key, bits & (2 ** i) ? !good[key] : good[key]])) as Facts;
  const seenBad = keys.some((key) => !hidden.includes(key) && facts[key] !== good[key]);
  const hiddenBad = hidden.some((key) => facts[key] !== good[key]);
  if (rev1(facts) !== (seenBad ? "409" : hiddenBad ? "held" : "shown")) oldWrong++;
  for (const reachable of [true, false]) for (const serverHidden of [true, false]) {
    combinations++;
    const want = seenBad || !reachable ? "409" : hiddenBad || serverHidden ? "held" : "shown";
    if (two(facts, reachable, serverHidden) !== want) wrong++;
  }
}
console.log({ combinations, wrong, revision1WrongOf1024: oldWrong });

// Step 6 "the statement of step 3 once more, leaving out the new call": what the accept rule says after step 4 has run.
const accept = {
  kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true,
  actorIsRecipient: true, requestPending: true, requestExpired: false, requestBindingValid: true,
  languageShared: true, withinLimits: true, eitherInLiveCall: false,
};
const again = (change: Partial<typeof accept>) => callEligibility({ kind: "practice", stage: "accept", facts: { ...accept, ...change } });
console.log("step 3, all well:", again({}));
console.log("step 6, own UPDATE of step 4 is visible:", again({ requestPending: false }));
console.log("step 6, step 5 waited past expiresAt:", again({ requestExpired: true }));
