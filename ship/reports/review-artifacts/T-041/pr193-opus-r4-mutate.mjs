// Round 4 mutation run for PR #193. Copies of packages/shared/src only; never touches the checkout. Four at a time.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = join(here, "../../projects/yaarian");
const src = join(yaarian, "packages/shared/src");
const T = "talk.ts";
const WHO = '[!facts.requesterIsParticipant, "not_participant"],\n  credential,\n  [!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted, "not_accepted"],\n  [facts.pastDeadline, "past_deadline"],';
const ACC = '[!facts.actorIsRecipient, "not_recipient"],\n        [!facts.requestPending, "request_closed"],\n        [facts.requestExpired, "request_expired"],\n        [!facts.requestBindingValid, "binding_invalid"],';
const REFINE = "(request.callId !== undefined) === (request.status === \"accepted\")";

// group, name, file, from, to
const M = [
  ["base", "baseline", T, "", ""],
  ["r1-killed", "accept: drop recipient check", T, '[!facts.actorIsRecipient, "not_recipient"],', ""],
  ["r1-killed", "accept: drop expiry check", T, '[facts.requestExpired, "request_expired"],', ""],
  ["r1-killed", "pair: drop block check", T, '[facts.blockedEitherWay, "blocked"],', ""],
  ["r1-killed", "pair: check only caller adult", T, "!facts.callerDeclaredAdult || !facts.calleeDeclaredAdult", "!facts.callerDeclaredAdult"],
  ["r1-killed", "running: drop deadline check", T, '[facts.pastDeadline, "past_deadline"],', ""],
  ["r1-killed", "running: drop binding check", T, '[!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted', "[!facts.callAccepted"],
  ["r1-killed", "token: drop session check", T, '[!facts.sessionAllowed, "other_session"]', '[false, "other_session"]'],
  ["r1-killed", "join: drop identity check", T, '[!facts.identityBound, "identity_invalid"]', '[false, "identity_invalid"]'],
  ["r1-killed", "unknown kind treated as friend", T, 'if (!kind.success) return refuse("unknown_kind");', 'if (!kind.success) return friendDecision("token", input.facts);'],
  ["r1-killed", "unknown stage treated as join", T, 'if (!stage.success) return refuse("unknown_stage");', 'if (!stage.success) return practiceDecision("join", input.facts);'],
  ["r1-killed", "open handled as practice", T, 'case "open":\n      return refuse("not_supported");', 'case "open":\n      return practiceDecision(stage.data, input.facts);'],
  ["r1-killed", "practice may ring", T, 'return refuse("ring_not_allowed");', "return { eligible: true };"],
  ["r1-killed", "friend accept uses token rule", T, 'case "accept":\n    case "ring":\n      return callRingEligibility', 'case "accept":\n      return roomTokenEligibility(RoomTokenFacts.parse(input));\n    case "ring":\n      return callRingEligibility'],
  ["r1-killed", "friend join always eligible", T, 'case "token":\n    case "join":\n      return roomTokenEligibility', 'case "join":\n      return { eligible: true };\n    case "token":\n      return roomTokenEligibility'],
  ["r1-killed", "join facts not strict", T, "PracticeJoinFacts = z.strictObject", "PracticeJoinFacts = z.object"],
  ["r1-killed", "request strips unknown keys", T, "export const TalkRequest = z\n  .strictObject", "export const TalkRequest = z\n  .object"],
  ["r1-killed", "call view may be ringing", T, 'z.enum(["accepted", "ended"])', 'z.enum(["ringing", "accepted", "ended"])'],
  ["r1-killed", "push carries requester", "notifications.ts", "requestId: TalkRequestId }", "requestId: TalkRequestId, requester: z.string().optional() }"],
  ["r1-killed", "calls.ts: a block is ignored", "calls.ts", 'if (facts.blockedEitherWay) return "blocked";', ""],
  ["r1-killed", "calls.ts: consent is ignored", "calls.ts", 'if (!facts.mutualConsent) return "no_mutual_consent";', ""],
  ["r1-killed", "calls.ts: token for a ringing call", "calls.ts", 'if (facts.callState !== "accepted") return { eligible: false, reason: "not_accepted" };', ""],
  ["r1-SURVIVED", "ORDER token/join: pair before participant", T, `${WHO}\n  ...pairChecks(facts),`, `...pairChecks(facts),\n  ${WHO}`],
  ["r1-SURVIVED", "ORDER accept: pair before recipient", T, `${ACC}\n        ...pairChecks(facts),`, `...pairChecks(facts),\n        ${ACC}`],
  ["r1-SURVIVED", "status closed removed", T, '"accepted", "cancelled", "closed"]', '"accepted", "cancelled"]'],
  ["r1-SURVIVED", "status cancelled removed", T, '"accepted", "cancelled", "closed"]', '"accepted", "closed"]'],
  ["r1-SURVIVED", "call view: ended removed", T, 'z.enum(["accepted", "ended"])', 'z.enum(["accepted"])'],
  ["r1-SURVIVED", "action decline removed", T, '["accept", "decline", "cancel"]', '["accept", "cancel"]'],
  ["r1-SURVIVED", "action end added", T, '["accept", "decline", "cancel"]', '["accept", "decline", "cancel", "end"]'],
  ["r1-SURVIVED", "max request time 300 s to 1 day", T, "MAX_TALK_REQUEST_TTL_SECONDS = 300", "MAX_TALK_REQUEST_TTL_SECONDS = 86400"],
  ["r1-SURVIVED", "max call 60 min to 10 h", T, "MAX_PRACTICE_CALL_MINUTES = 60", "MAX_PRACTICE_CALL_MINUTES = 600"],
  ["r1-SURVIVED", "idempotency key any string", T, "idempotencyKey: z.uuidv4()", "idempotencyKey: z.string()"],
  ["r1-SURVIVED", "idempotency key optional", T, "idempotencyKey: z.uuidv4()", "idempotencyKey: z.uuidv4().optional()"],
  ["r1-SURVIVED", "optional unchecked fact added to accept", T, "actorIsRecipient: z.boolean(),", "actorIsRecipient: z.boolean(),\n  pairExcluded: z.boolean().optional(),"],
  ["new", "accept: drop binding check", T, '[facts.requestExpired, "request_expired"],\n        [!facts.requestBindingValid, "binding_invalid"],', '[facts.requestExpired, "request_expired"],'],
  ["new", "accept: drop language check", T, '[!facts.requestBindingValid, "binding_invalid"],\n        ...pairChecks(facts),\n        [!facts.languageShared, "language_not_shared"],', '[!facts.requestBindingValid, "binding_invalid"],\n        ...pairChecks(facts),'],
  ["new", "join: drop current-room check", T, '[!facts.roomCurrent, "room_outdated"],', ""],
  ["new", "join: old room reported as identity", T, '[!facts.roomCurrent, "room_outdated"]', '[!facts.roomCurrent, "identity_invalid"]'],
  ["new", "callId rule removed", T, REFINE, "true"],
  ["new", "callId may be missing when accepted", T, REFINE, 'request.callId === undefined || request.status === "accepted"'],
  ["new", "callId may be present when not accepted", T, REFINE, 'request.status !== "accepted" || request.callId !== undefined'],
  ["new", "callId any string", T, "callId: CallId.optional()", "callId: z.string().optional()"],
  ["new", "ORDER accept: binding before recipient", T, ACC, '[!facts.requestBindingValid, "binding_invalid"],\n        [!facts.actorIsRecipient, "not_recipient"],\n        [!facts.requestPending, "request_closed"],\n        [facts.requestExpired, "request_expired"],'],
  ["r4", "accept: drop limit check", T, '[!facts.withinLimits, "over_limit"],\n        [facts.eitherInLiveCall, "busy"],\n      ]);\n    }\n    case "token"', '[facts.eitherInLiveCall, "busy"],\n      ]);\n    }\n    case "token"'],
  ["r4", "accept: limit fact removed from schema and rule", T, "   * never uses up another.\n   */\n  withinLimits: z.boolean(),", "   * never uses up another.\n   */\n  withinLimits: z.boolean().optional(),"],
  ["r4", "bind: request id ignored", T, "return request.id === call.requestId && ", "return "],
  ["r4", "bind: kind ignored", T, " && request.kind === call.kind", ""],
  ["r4", "bind: requester ignored", T, " && request.requester === call.caller", ""],
  ["r4", "bind: recipient ignored", T, " && request.recipient === call.callee", ""],
  ["r4", "bind: either direction accepted", T, "request.requester === call.caller && request.recipient === call.callee", "[call.caller, call.callee].includes(request.requester) && [call.caller, call.callee].includes(request.recipient)"],
  ["r4", "credential never checked", T, "\n  credential,", ""],
  ["r4", "ORDER credential after binding", T, 'credential,\n  [!facts.requestBindingValid, "binding_invalid"],', '[!facts.requestBindingValid, "binding_invalid"],\n  credential,'],
  ["r4", "ORDER credential after the pair", T, '  credential,\n  [!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted, "not_accepted"],\n  [facts.pastDeadline, "past_deadline"],\n  ...pairChecks(facts),', '  [!facts.requestBindingValid, "binding_invalid"],\n  [!facts.callAccepted, "not_accepted"],\n  [facts.pastDeadline, "past_deadline"],\n  ...pairChecks(facts),\n  credential,'],
  ["r4", "ORDER credential before participant", T, '[!facts.requesterIsParticipant, "not_participant"],\n  credential,', 'credential,\n  [!facts.requesterIsParticipant, "not_participant"],'],
  ["r4", "ORDER join: room before the pair", T, '...runningCallChecks(facts, [!facts.identityBound, "identity_invalid"]),\n        [!facts.roomCurrent, "room_outdated"],', '[!facts.roomCurrent, "room_outdated"],\n        ...runningCallChecks(facts, [!facts.identityBound, "identity_invalid"]),'],
  ["astra", "facts read before kind and stage", T, "const kind = CallKind.safeParse(input.kind);", "const early = input.facts;\n  const kind = CallKind.safeParse(early === undefined ? input.kind : input.kind);"],
  ["astra", "friend rule: blocked before not_friends", "calls.ts", 'if (!facts.areFriends) return "not_friends";\n  if (facts.blockedEitherWay) return "blocked";', 'if (facts.blockedEitherWay) return "blocked";\n  if (!facts.areFriends) return "not_friends";'],
  ["astra", "free prompt on read", T, "...requestChoice,\n    id: TalkRequestId,", "...requestChoice,\n    promptId: z.string(),\n    id: TalkRequestId,"],
  ["astra", "push id any string", "notifications.ts", 'z.literal("talk.request.received"), requestId: TalkRequestId', 'z.literal("talk.request.received"), requestId: z.string()'],
  ["astra", "extra optional declineReason on read", T, "callId: CallId.optional(),", "callId: CallId.optional(),\n    declineReason: z.string().optional(),"],
  ["r4", "extra optional field on the call view", T, "acceptedByThisSession: z.boolean().optional(),", "acceptedByThisSession: z.boolean().optional(),\n    endReason: z.string().optional(),"],
];

const vitest = (work) => new Promise((done, fail) => {
  const report = join(work, "report.json");
  writeFileSync(report, "");
  const child = spawn(join(yaarian, "node_modules/.bin/vitest"), ["run", "--root", work, "--reporter=json", `--outputFile=${report}`], { stdio: "ignore" });
  child.on("error", fail);
  child.on("close", () => {
    const json = JSON.parse(readFileSync(report, "utf8"));
    done(json.testResults.flatMap((file) => {
      const name = file.name.split("/").pop();
      if (file.assertionResults.length === 0) return [`${name}: LOAD ERROR ${file.message.slice(0, 120)}`];
      return file.assertionResults.filter((t) => t.status === "failed").map((t) => `${name}: ${t.title}`);
    }));
  });
});
const lines = [];
const only = process.argv[2];
const queue = M.map((m, i) => [i, m]).filter(([, m]) => !only || m[1].includes(only));
const worker = async (slot) => {
  const work = join(here, `work${slot}`);
  mkdirSync(work, { recursive: true });
  if (!existsSync(join(work, "node_modules"))) symlinkSync(join(yaarian, "node_modules"), join(work, "node_modules"));
  writeFileSync(join(work, "package.json"), '{"type":"module","private":true}');
  for (let item = queue.shift(); item; item = queue.shift()) {
    const [index, [group, name, file, from, to]] = item;
    cpSync(src, join(work, "src"), { recursive: true });
    if (group !== "base") {
      const path = join(work, "src", file);
      const text = readFileSync(path, "utf8");
      const count = text.split(from).length - 1;
      if (count !== 1) { lines[index] = `NOT APPLIED (${count})  ${group}  ${name}`; continue; }
      writeFileSync(path, text.replace(from, () => to));
    }
    const failed = await vitest(work);
    const own = failed.filter((t) => t.startsWith("talk.test.ts"));
    const verdict = failed.length === 0 ? "SURVIVED" : own.length === 0 ? "KILLED-ELSEWHERE" : "KILLED";
    lines[index] = `${verdict}  ${group}  ${name}  [${failed.length}] ${(own[0] ?? failed[0] ?? "").slice(0, 110)}`;
  }
};
await Promise.all([0, 1, 2, 3].map(worker));
console.log(lines.filter(Boolean).join("\n"));
