// Usage: node fault.mjs <name>. Plants one fault in this worktree, runs its tests, and puts the bytes back.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const STEP = "src/safety/erase/request-step.ts";
const S3 = ["src/friend-request-end.test.ts"];
const TOLD = ["src/friend-request-end.test.ts", "src/friend-request-expiry.test.ts", "src/staff/tell.test.ts", "src/auth/close-account.test.ts"];
const FAULTS = {
  "status-not-compared": [STEP, "WHERE id = $1 AND status = $2 FOR UPDATE NOWAIT", "WHERE id = $1 AND $2::text IS NOT NULL FOR UPDATE NOWAIT", S3],
  "accounts-not-locked": [STEP, "if (ids.length) await db.query(\"SELECT id FROM accounts", "if (ids.length > 99) await db.query(\"SELECT id FROM accounts", S3],
  "refused-lock-thrown": [STEP, '"55P03", ', "", S3],
  "youngest-first": [STEP, "ORDER BY expires_at, id LIMIT 1", "ORDER BY expires_at DESC, id LIMIT 1", S3],
  "late-at-48": [STEP, "interval '60 hours'", "interval '48 hours'", S3],
  "marks-always-written": ["src/safety/erase/use-mark.ts", ") > ${storedRank}`", ") >= ${storedRank}`", S3],
  "staff-tells-unknown": ["src/staff/tell.ts", '`AND ${requestKnownSql("r")}`', '""', TOLD],
  "block-tells-unknown": ["src/friends.ts", "OR (sender = $2 AND recipient = $1))\n    RETURNING r.*, ${knownRequest} AS known", "OR (sender = $2 AND recipient = $1))\n    RETURNING r.*, true AS known", TOLD],
  "closing-tells-unknown": ["src/friends.ts", "FROM open WHERE r.id = open.id RETURNING r.*, ${knownRequest} AS known", "FROM open WHERE r.id = open.id RETURNING r.*, true AS known", TOLD],
  "first-look-without-line": ["src/friends.ts", "WHERE id = $1 AND ${knownRequest}`, [id]);\n  if (!initial", "WHERE id = $1`, [id]);\n  if (!initial", S3],
  "f-t-048-31-rewrite": ["migrations/029_account_lines.sql", "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;\nANALYZE accounts;",
    "ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;", ["src/auth/account-lines.test.ts", "-t", "never tells a request of an old server"]],
  "f-t-048-31-control": ["migrations/029_account_lines.sql", "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;\nANALYZE accounts;",
    "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;\nANALYZE accounts;\n", ["src/auth/account-lines.test.ts", "-t", "never tells a request of an old server"]],
};
const [file, from, to, tests] = FAULTS[process.argv[2]];
const path = `${BACKEND}/${file}`;
const before = readFileSync(path, "utf8");
if (before.split(from).length !== 2) throw new Error("the text to change is not there exactly once");
const marker = file.endsWith(".ts") ? `\nprocess.getBuiltinModule("node:fs").appendFileSync("${ROOT}/data/t052-s3-o/loaded.txt", "${process.argv[2]}\\n");\n` : "\nDO $$ BEGIN RAISE NOTICE 'fault'; END $$;\n";
try {
  writeFileSync(path, before.replace(from, () => to) + marker);
  const probe = process.argv[3] === "gaps";
  const run = spawnSync("bash", probe ? [`${ROOT}/data/t052-s3-o/probe.sh`, "gaps.mts", "pending"] : [`${ROOT}/data/t052-s3-o/run.sh`, ...tests], { encoding: "utf8", timeout: 400_000 });
  const out = `${run.stdout}${run.stderr}`;
  console.log(out);
  console.log("SUMMARY", process.argv[2], "| exit", run.status, "| loaded", file.endsWith(".ts") ? readFileSync(`${ROOT}/data/t052-s3-o/loaded.txt`, "utf8").includes(process.argv[2]) : "sql file",
    "|", [...new Set(out.match(/(?:AssertionError|Error|error): .*/g) ?? [])].slice(0, 3).join(" / "));
} finally {
  writeFileSync(path, before);
}
