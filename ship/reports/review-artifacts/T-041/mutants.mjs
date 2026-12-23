// Usage: node mutants.mjs FROM TO. Edits only the scratch copy of migration 026; runs one vitest process at a time.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const be = new URL("./yaarian/services/backend/", import.meta.url).pathname;
const file = `${be}migrations/026_talk_requests.sql`;
const source = readFileSync(new URL("../../projects/yaarian/services/backend/migrations/026_talk_requests.sql", import.meta.url), "utf8");
const AFTER = "  CONSTRAINT talk_requests_closed_after_created_check CHECK (closed_at >= created_at),\n";
const TIME = "  CONSTRAINT talk_requests_accept_in_time_check CHECK (status <> 'accepted' OR closed_at < expires_at),\n";
const WORDS = "('hangup','time_up','blocked','lost','staff','legacy')";
const mutants = [
  ["unchanged", "", ""],
  ["pkey", "CREATE TABLE talk_requests (\n  id text PRIMARY KEY", "CREATE TABLE talk_requests (\n  id text NOT NULL"],
  ["requester fkey", "requester text NOT NULL REFERENCES accounts(id)", "requester text NOT NULL"],
  ["recipient fkey", "recipient text NOT NULL REFERENCES accounts(id)", "recipient text NOT NULL"],
  ["attendance -> calls", "call_id text NOT NULL REFERENCES call_refs(id)", "call_id text NOT NULL REFERENCES calls(id)"],
  ["drop closed_after", AFTER, ""],
  ["drop accept_in_time", TIME, ""],
  ["closed_after: > for >=", AFTER, AFTER.replace(">=", ">")],
  ["closed_after: accepted only", AFTER, AFTER.replace("(closed_at", "(status <> 'accepted' OR closed_at")],
  ["accept_in_time: <= for <", TIME, TIME.replace("closed_at <", "closed_at <=")],
  ["accept_in_time: every word", TIME, TIME.replace("status <> 'accepted' OR ", "")],
  ["state in calls_id_kind_key", "UNIQUE (id, kind),", "UNIQUE (id, kind, state),"],
  ...["hangup", "time_up", "blocked", "lost", "staff", "legacy"].map((w) => [`end word ${w}`, WORDS, WORDS.replace(`'${w}'`, "'x_none'")]),
];
for (const [name, from, to] of mutants.slice(Number(process.argv[2]), Number(process.argv[3]))) {
  if (!source.includes(from) || (from && from === to)) { console.log(`${name}: NOT APPLIED`); continue; }
  writeFileSync(file, source.replace(from, () => to));
  const run = spawnSync("npx", ["--no-install", "vitest", "run", "src/talk-schema.test.ts", "-t", "026 constraints", "--no-fsModuleCache"],
    { cwd: be, encoding: "utf8", env: { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", NO_COLOR: "1" } });
  const out = run.stdout + run.stderr;
  const failed = [...new Set([...out.matchAll(/FAIL .*? > (.*)/g)].map((m) => m[1].replace("026 constraints > ", "").slice(0, 70)))];
  console.log(`${name}: ${run.status === 0 ? "GREEN" : "RED"} | ${(out.match(/Tests .*/) ?? ["no tests line"])[0]} | ${failed.join(" ; ")}`);
}
writeFileSync(file, source);
