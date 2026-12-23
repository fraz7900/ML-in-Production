// Odd-input probe: which non-legitimate inputs end in "eligible"? Runs against the built package.
import { callEligibility } from "../../projects/yaarian/packages/shared/dist/index.js";

const pair = { kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true };
const good = { ...pair, actorIsRecipient: true, requestPending: true, requestExpired: false, eitherInLiveCall: false };
const bad = { ...good, blockedEitherWay: true };
const ask = (label, make) => {
  let result;
  try { result = JSON.stringify(callEligibility(make())); } catch (error) { result = `throws ${error?.name}`; }
  console.log(label.padEnd(48), result);
};
const at = (kind, stage, facts) => () => ({ kind, stage, facts });
ask("control good", at("practice", "accept", good));
ask("input null", () => null);
ask("input undefined", () => undefined);
ask("input {}", () => ({}));
for (const kind of [null, undefined, 0, 1, true, ["practice"], ["friend"], {}, new String("practice"), "toString", "hasOwnProperty", "practice\u0000", "practice "]) {
  ask(`kind ${typeof kind} ${JSON.stringify(kind)}`, at(kind, "accept", good));
}
for (const stage of [null, undefined, 0, ["accept"], new String("accept"), "constructor", "__proto__", "Accept"]) {
  ask(`stage ${typeof stage} ${JSON.stringify(stage)}`, at("practice", stage, good));
}
for (const facts of [null, [], [good], 1, "x", true, new Map(Object.entries(good)), () => good]) ask(`facts ${Object.prototype.toString.call(facts)}`, at("practice", "accept", facts));
ask("facts 1/0 instead of booleans", at("practice", "accept", Object.fromEntries(Object.entries(good).map(([k, v]) => [k, v ? 1 : 0]))));
ask("facts null value", at("practice", "accept", { ...good, blockedEitherWay: null }));
ask("facts undefined value", at("practice", "accept", { ...good, blockedEitherWay: undefined }));
ask("facts new Boolean(false) for block", at("practice", "accept", { ...good, blockedEitherWay: new Boolean(false) }));
ask("facts inherited from prototype (good)", at("practice", "accept", Object.create(good)));
ask("facts own bad over inherited good", at("practice", "accept", Object.assign(Object.create(good), { blockedEitherWay: true })));
ask("facts JSON __proto__ extra key", at("practice", "accept", JSON.parse(JSON.stringify(good).replace("{", '{"__proto__":{"blockedEitherWay":true},'))));
ask("facts symbol extra key", at("practice", "accept", { ...good, [Symbol("areFriends")]: true }));
ask("facts bad", at("practice", "accept", bad));
let reads = 0;
ask("facts getter flips to blocked after first read", at("practice", "accept", Object.defineProperty({ ...good }, "blockedEitherWay", { enumerable: true, get: () => reads++ > 0 })));
ask("retry: accept stage on an accepted request", at("practice", "accept", { ...good, requestPending: false, eitherInLiveCall: true }));
ask("language no longer shared, passed at accept", at("practice", "accept", { ...good, languageShared: false }));
ask("over limit, passed at accept", at("practice", "accept", { ...good, withinLimits: false }));
ask("request of another kind, passed at accept", at("practice", "accept", { ...good, requestBindingValid: false }));
const everyPair = Object.entries(pair).map(([k, v]) => [k, !v]);
for (const [k, v] of everyPair) ask(`own or partner? ${k}`, at("practice", "accept", { ...good, [k]: v }));
