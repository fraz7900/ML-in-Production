// Which reply does A get, if the design's section 8 step 4 is built as written, for two reasons at once?
// Uses the real contract at 68b7f3b3. Usage: tsx probe-reasons.ts
import { callEligibility } from "./calls/projects/yaarian/packages/shared/src/talk.ts";

const HELD = new Set(["busy", "restricted", "email_not_confirmed", "over_limit"]);
const healthy = {
  kindEnabled: true, blockedEitherWay: false, eitherSuspended: false, eitherRestricted: false,
  callerDeclaredAdult: true, calleeDeclaredAdult: true, bothEmailConfirmed: true,
  languageShared: true, withinLimits: true, eitherInLiveCall: false,
};
const reply = (change: Partial<typeof healthy>): string => {
  const decision = callEligibility({ kind: "practice", stage: "request", facts: { ...healthy, ...change } });
  if (decision.eligible) return "201 shown";
  return HELD.has(decision.reason) ? `201 held (${decision.reason})` : `409 not_available (${decision.reason})`;
};
const rows: [string, Partial<typeof healthy>][] = [
  ["language that B does not have, B otherwise healthy", { languageShared: false }],
  ["the same, and staff barred B", { languageShared: false, eitherRestricted: true }],
  ["the same, and B has no confirmed email", { languageShared: false, bothEmailConfirmed: false }],
  ["the same, and B in a call", { languageShared: false, eitherInLiveCall: true }],
  ["the same, and B has five open requests", { languageShared: false, withinLimits: false }],
  ["B not adult (profile 404)", { calleeDeclaredAdult: false }],
  ["B not adult (profile 404) and barred", { calleeDeclaredAdult: false, eitherRestricted: true }],
  ["blocked and barred", { blockedEitherWay: true, eitherRestricted: true }],
];
for (const [name, change] of rows) console.log(name.padEnd(52), "->", reply(change));
