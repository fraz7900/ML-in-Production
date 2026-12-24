// Deliberate faults in private copies. node mutants.mjs <group>; each group works in its own copy (m-<group>), one worker.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HERE = import.meta.dirname;
const group = process.argv[2];
const copy = join(HERE, `m-${group}`);
if (!existsSync(copy)) cpSync(join(HERE, "m"), copy, { recursive: true, verbatimSymlinks: true });
const be = join(copy, "services/backend");
const MIG = "services/backend/migrations/031_talk_asking.sql";
const DB = "services/backend/src/db.ts";
const LOG = "services/backend/src/logging.ts";
const APP = "services/backend/src/app.ts";
const SCAN = "services/backend/src/lock-sites.ts";
const TALK = "packages/shared/src/talk.ts";
const M = ["src/talk-asking-migration.test.ts", "src/talk-schema.test.ts"];
const K = ["src/lock-sites.talk.test.ts"];
const L = ["src/talk-log-words.test.ts"];
const REQ_IDX = "CREATE UNIQUE INDEX pending_talk_request_requester ON talk_requests (requester) WHERE status = 'pending';";
const groups = {
  mig1: [
    ["pair index counts held", MIG, "WHERE status = 'pending' AND NOT held;", "WHERE status = 'pending';", M],
    ["requester index not unique", MIG, REQ_IDX, REQ_IDX.replace("UNIQUE ", ""), M],
    ["requester index leaves held out", MIG, REQ_IDX, REQ_IDX.replace("'pending'", "'pending' AND NOT held"), M],
    ["a status is lost", MIG, "\n  'withdrawn_switch'));", "\n  'withdrawn_switcx'));", M],
    ["no table lock first", MIG, "LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE;", "", M],
  ],
  mig2: [
    ["held may be null", MIG, "boolean NOT NULL DEFAULT false", "boolean DEFAULT false", M],
    ["status check not valid", MIG, "\n  'withdrawn_switch'));", "\n  'withdrawn_switch')) NOT VALID;", M],
    ["another table is locked too", MIG, "ACCESS EXCLUSIVE MODE;", "ACCESS EXCLUSIVE MODE;\nLOCK TABLE calls IN ACCESS EXCLUSIVE MODE;", M],
    ["guard lets held change", MIG, "\n-- One open request", "\nCREATE OR REPLACE FUNCTION guard_talk_request() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.status <> 'pending' OR (to_jsonb(NEW) - '{status,closed_at,held}'::text[]) IS DISTINCT FROM (to_jsonb(OLD) - '{status,closed_at,held}'::text[]) OR (NEW.status = 'accepted' AND NEW.closed_at >= OLD.expires_at) THEN RAISE EXCEPTION 'x' USING ERRCODE = 'check_violation', CONSTRAINT = 'talk_requests_guard'; END IF; RETURN NEW; END; $$;\n-- One open request", M],
    ["columns of the last index swapped", MIG, "(requester, created_at)", "(created_at, requester)", M],
  ],
  code: [
    ["key (seq, 1)", DB, "xact_lock($1::int, 0)\", [seq]", "xact_lock($1::int, 1)\", [seq]", K],
    ["key (0, seq)", DB, "xact_lock($1::int, 0)\", [seq]", "xact_lock(0, $1::int)\", [seq]", K],
    ["two spaces DESC", DB, "ORDER BY lock_seq\", [[a, b]]", "ORDER BY lock_seq  DESC\", [[a, b]]", K],
    ["only the first key", DB, "for (const seq of seqs) await db.query(\"SELECT pg_advisory_xact_lock($1::int, 0)", "for (const seq of seqs.slice(0, 1)) await db.query(\"SELECT pg_advisory_xact_lock($1::int, 0)", K],
    ["five words not in the log", LOG, "...TalkRefusalCode.options, ", "", L],
    ["met_row not in the log", LOG, "\"talk_insert_met_row\", ", "", L],
    ["ring_sweep_failed not in the log", LOG, "\"talk_insert_met_row\", \"ring_sweep_failed\", ", "\"talk_insert_met_row\", ", L],
    ["talk_sweep_failed not in the log", LOG, ", \"talk_sweep_failed\"]", "]", L],
    ["the log word goes to the client", APP, "send({ error: code });", "send({ error: (error instanceof HttpError ? error.logCode : undefined) ?? code });", L],
    ["scan: helper list", SCAN, "NOTICE_KEY, TALK_KEY];", "NOTICE_KEY];", K],
    ["scan: notice job may take it", SCAN, " || name === TALK_KEY || forbidden", " || forbidden", K],
    ["scan: read/terminal/report may take it", SCAN, "NOTICE_KEY, TALK_KEY, \"lockMembership\"", "NOTICE_KEY, \"lockMembership\"", K],
    ["scan: shape rule off", SCAN, "candidate.name !== TALK_KEY && ZERO_SECOND.test", "false && ZERO_SECOND.test", K],
    ["scan: twice off", SCAN, "takes.length > 1", "takes.length > 9", K],
    ["scan: callees before not followed", SCAN, "if (reaches(before, touchesRows))", "if (touchesRows(before))", K],
    ["scan: call key only when direct", SCAN, "if (reaches(segment, (s) => calledNames(inTransaction(s.text)).includes(CALL_KEY)))", "if (calledNames(code).includes(CALL_KEY))", K],
    ["scan: aliases not followed", SCAN, "if (!meanings(first[1]!).includes(TALK_KEY)) continue;", "if (first[1] !== TALK_KEY) continue;", K],
    ["scan: INSERT and DELETE not seen", SCAN, "|INSERT INTO|DELETE FROM|UPDATE (?:ONLY )?[\\w.]+", "|UPDATE (?:ONLY )?[\\w.]+", K],
    ["scan: only the first advisory call of the helper", SCAN, "talkCalls === 0 || talkCalls !== (talkText.match(ZERO_SECOND_EXCLUSIVE) ?? []).length", "!talkText.match(ZERO_SECOND_EXCLUSIVE)", K],
  ],
  shared: [
    ["not_reachable after busy (request)", TALK, "        [!facts.otherReachable, \"not_reachable\"],\n        [!facts.languageShared, \"language_not_shared\"],\n        [!facts.withinLimits, \"over_limit\"],\n        [facts.eitherInLiveCall, \"busy\"],", "        [!facts.languageShared, \"language_not_shared\"],\n        [!facts.withinLimits, \"over_limit\"],\n        [facts.eitherInLiveCall, \"busy\"],\n        [!facts.otherReachable, \"not_reachable\"],", ["src/talk.test.ts"]],
    ["not_reachable before the pair (request)", TALK, "        ...pairChecks(facts),\n        [!facts.otherReachable, \"not_reachable\"],\n        [!facts.languageShared, \"language_not_shared\"],\n        [!facts.withinLimits", "        [!facts.otherReachable, \"not_reachable\"],\n        ...pairChecks(facts),\n        [!facts.languageShared, \"language_not_shared\"],\n        [!facts.withinLimits", ["src/talk.test.ts"]],
    ["not_reachable before not_recipient (accept)", TALK, "        [!facts.actorIsRecipient, \"not_recipient\"],\n        [!facts.requestPending", "        [!facts.otherReachable, \"not_reachable\"],\n        [!facts.actorIsRecipient, \"not_recipient\"],\n        [!facts.requestPending", ["src/talk.test.ts"]],
    ["a fourth own state", TALK, "\"ready\", \"practice_off\", \"email_not_confirmed\"]) });", "\"ready\", \"practice_off\", \"email_not_confirmed\", \"barred\"]) });", ["src/talk.test.ts"]],
  ],
};
const vitest = join(HERE, "m/node_modules/.bin/vitest");
const run = (cwd, files) => spawnSync(vitest, ["run", "--maxWorkers=1", "--fsModuleCache=false", ...files], { cwd, encoding: "utf8", timeout: 300_000 });
const verdict = ({ status, stdout, stderr }) => {
  const out = `${stdout}${stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
  const names = [...out.matchAll(/^\s*FAIL\s+(.*)$/gm)].map((found) => found[1].slice(0, 150));
  return `${status === 0 ? "SURVIVED" : "noticed"} ${/^\s*Tests\s.*$/m.exec(out)?.[0].trim() ?? out.slice(-300)}${names.length ? `\n      ${[...new Set(names)].slice(0, 3).join("\n      ")}` : ""}`;
};
for (const [name, file, from, to, files] of groups[group]) {
  const path = join(copy, file);
  const original = readFileSync(path, "utf8");
  const at = original.lastIndexOf(from);
  if (at < 0) { console.log(`?? ${name}: text not found`); continue; }
  writeFileSync(path, original.slice(0, at) + to + original.slice(at + from.length));
  try {
    console.log(`${name}: ${verdict(run(group === "shared" ? join(copy, "packages/shared") : be, files))}`);
  } finally { writeFileSync(path, original); }
}
