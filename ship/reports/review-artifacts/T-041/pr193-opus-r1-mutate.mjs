// Mutation run for PR #193. Works on a copy of packages/shared/src; never touches the checkout.
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = join(here, "../../projects/yaarian");
const work = join(here, "work");
mkdirSync(work, { recursive: true });
if (!existsSync(join(work, "node_modules"))) symlinkSync(join(yaarian, "node_modules"), join(work, "node_modules"));
writeFileSync(join(work, "package.json"), '{"type":"module","private":true}');

const M = [
  ["baseline", "talk.ts", "", ""],
  ["accept: drop recipient check", "talk.ts", '[!facts.actorIsRecipient, "not_recipient"],', ""],
  ["accept: drop expiry check", "talk.ts", '[facts.requestExpired, "request_expired"],', ""],
  ["pair: drop block check", "talk.ts", '[facts.blockedEitherWay, "blocked"],', ""],
  ["pair: check only caller adult", "talk.ts", "!facts.callerDeclaredAdult || !facts.calleeDeclaredAdult", "!facts.callerDeclaredAdult"],
  ["running: drop deadline check", "talk.ts", '[facts.pastDeadline, "past_deadline"],', ""],
  ["running: drop binding check", "talk.ts", '[!facts.requestBindingValid, "binding_invalid"],', ""],
  ["token: drop session check", "talk.ts", ', [!facts.sessionAllowed, "other_session"]', ""],
  ["join: drop identity check", "talk.ts", ', [!facts.identityBound, "identity_invalid"]', ""],
  ["unknown kind treated as friend", "talk.ts", 'if (!kind.success) return refuse("unknown_kind");', 'if (!kind.success) return friendDecision("token", input.facts);'],
  ["unknown stage treated as join", "talk.ts", 'if (!stage.success) return refuse("unknown_stage");\n  switch (kind.data)', 'const st = stage.success ? stage.data : "join";\n  if (!stage.success) return kind.data === "practice" ? practiceDecision(st, input.facts) : friendDecision(st, input.facts);\n  switch (kind.data)'],
  ["open handled as practice", "talk.ts", 'case "open":\n      return refuse("not_supported");', 'case "open":\n      return practiceDecision(stage.data, input.facts);'],
  ["practice may ring", "talk.ts", 'return refuse("ring_not_allowed");', "return { eligible: true };"],
  ["friend accept uses token rule", "talk.ts", 'case "accept":\n    case "ring":\n      return callRingEligibility', 'case "accept":\n      return roomTokenEligibility(RoomTokenFacts.parse(input));\n    case "ring":\n      return callRingEligibility'],
  ["friend join always eligible", "talk.ts", 'case "join":\n      return roomTokenEligibility', 'case "join":\n      return { eligible: true };\n    // @ts-ignore\n    default:\n      return roomTokenEligibility'],
  ["join facts not strict", "talk.ts", "PracticeJoinFacts = z.strictObject", "PracticeJoinFacts = z.object"],
  ["request strips unknown keys", "talk.ts", "export const TalkRequest = z\n  .strictObject", "export const TalkRequest = z\n  .object"],
  ["call view may be ringing", "talk.ts", 'z.enum(["accepted", "ended"])', 'z.enum(["ringing", "accepted", "ended"])'],
  ["push carries requester", "notifications.ts", "requestId: TalkRequestId }", "requestId: TalkRequestId, requester: z.string().optional() }"],
  // Expected to be harder.
  ["ORDER token: pair reasons before participant", "talk.ts", '[!facts.requesterIsParticipant, "not_participant"],\n  [!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted, "not_accepted"],\n  [facts.pastDeadline, "past_deadline"],\n  ...pairChecks(facts),', '...pairChecks(facts),\n  [!facts.requesterIsParticipant, "not_participant"],\n  [!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted, "not_accepted"],\n  [facts.pastDeadline, "past_deadline"],'],
  ["ORDER accept: pair reasons before recipient", "talk.ts", '[!facts.actorIsRecipient, "not_recipient"],\n        [!facts.requestPending, "request_closed"],\n        [facts.requestExpired, "request_expired"],\n        ...pairChecks(facts),', '...pairChecks(facts),\n        [!facts.actorIsRecipient, "not_recipient"],\n        [!facts.requestPending, "request_closed"],\n        [facts.requestExpired, "request_expired"],'],
  ["status closed removed", "talk.ts", '"accepted", "cancelled", "closed"]', '"accepted", "cancelled"]'],
  ["status cancelled removed", "talk.ts", '"accepted", "cancelled", "closed"]', '"accepted", "closed"]'],
  ["call view: ended removed", "talk.ts", 'z.enum(["accepted", "ended"])', 'z.enum(["accepted"])'],
  ["action decline removed", "talk.ts", '["accept", "decline", "cancel"]', '["accept", "cancel"]'],
  ["action end added", "talk.ts", '["accept", "decline", "cancel"]', '["accept", "decline", "cancel", "end"]'],
  ["max request time 300 s to 1 day", "talk.ts", "MAX_TALK_REQUEST_TTL_SECONDS = 300", "MAX_TALK_REQUEST_TTL_SECONDS = 86400"],
  ["max call 60 min to 10 h", "talk.ts", "MAX_PRACTICE_CALL_MINUTES = 60", "MAX_PRACTICE_CALL_MINUTES = 600"],
  ["idempotency key any string", "talk.ts", "idempotencyKey: z.uuidv4()", "idempotencyKey: z.string()"],
  ["idempotency key optional", "talk.ts", "idempotencyKey: z.uuidv4()", "idempotencyKey: z.uuidv4().optional()"],
  ["fact added to accept but never checked (optional)", "talk.ts", "actorIsRecipient: z.boolean(),", "actorIsRecipient: z.boolean(),\n  pairExcluded: z.boolean().optional(),"],
  ["calls.ts: ring rule ignores a block", "calls.ts", 'if (facts.blockedEitherWay) return "blocked";', ""],
  ["calls.ts: ring rule ignores consent", "calls.ts", 'if (!facts.mutualConsent) return "no_mutual_consent";', ""],
  ["calls.ts: token for a ringing call", "calls.ts", 'if (facts.callState !== "accepted") return { eligible: false, reason: "not_accepted" };', ""],
];

const src = join(yaarian, "packages/shared/src");
const run = () => {
  const report = join(work, "report.json");
  writeFileSync(report, "");
  spawnSync(join(yaarian, "node_modules/.bin/vitest"), ["run", "--root", work, "--reporter=json", `--outputFile=${report}`], { encoding: "utf8" });
  const json = JSON.parse(readFileSync(report, "utf8"));
  if (json.numTotalTests < 300 && json.numFailedTestSuites === 0) throw new Error("too few tests ran");
  return json.testResults.flatMap((file) => {
    const name = file.name.split("/").pop();
    if (file.status === "failed" && file.assertionResults.length === 0) return [`${name}: LOAD ERROR ${file.message.slice(0, 120)}`];
    return file.assertionResults.filter((t) => t.status === "failed").map((t) => `${name}: ${t.title}`);
  });
};
for (const [name, file, from, to] of M) {
  cpSync(src, join(work, "src"), { recursive: true });
  if (name !== "baseline") {
    const path = join(work, "src", file);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) { console.log(`NOT APPLIED  ${name} (${text.split(from).length - 1} matches)`); continue; }
    writeFileSync(path, text.replace(from, () => to));
  }
  const failed = run();
  const own = failed.filter((t) => t.startsWith("talk.test.ts"));
  const verdict = failed.length === 0 ? "SURVIVED" : own.length === 0 ? "KILLED (other file only)" : "KILLED";
  console.log(`${verdict}  ${name}  [${failed.length}] ${(own[0] ?? failed[0] ?? "").slice(0, 130)}`);
}
