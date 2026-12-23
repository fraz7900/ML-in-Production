// node mutants-r2.mjs <copy>/services/<backend folder> <shard 0|1>. Each shard works in its own copy of the backend; one vitest worker each.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const [root, shard] = [process.argv[2], Number(process.argv[3])];
const M = "migrations/029_account_lines.sql";
const R = "src/auth/routes.ts";
const EMPTY = "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;";
const LINES = "src/auth/account-lines.test.ts";
const SESSIONS = "src/auth/session-routes.test.ts";
const mutants = [
  ["none (control)", M, "", "", [LINES, SESSIONS]],
  ["rewrite put back", M, EMPTY, "ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;", [LINES]],
  ["no ANALYZE", M, "ANALYZE accounts;\n", "", [LINES]],
  ["no CHECK on install_id", M, "ALTER TABLE accounts ADD CONSTRAINT accounts_no_install_id CHECK (install_id IS NULL);", "", [LINES]],
  ["CHECK NOT VALID", M, "CHECK (install_id IS NULL);", "CHECK (install_id IS NULL) NOT VALID;", [LINES]],
  ["hash index not partial", M, "(install_hash) WHERE install_hash IS NOT NULL;", "(install_hash);", [LINES]],
  ["hash index not unique", M, "CREATE UNIQUE INDEX accounts_install_hash", "CREATE INDEX accounts_install_hash", [LINES]],
  ["no accounts_by_line", M, "CREATE INDEX accounts_by_line ON accounts (line_id) WHERE line_id IS NOT NULL;", "", [LINES]],
  ["no sessions_by_account", M, "CREATE INDEX sessions_by_account ON sessions (account_id);", "", [LINES]],
  ["trigger drops the hash", M, "NEW.install_hash := encode(sha256(convert_to(NEW.install_id::text, 'UTF8')), 'hex');", "", [LINES]],
  ["registration 30 days", R, "getTime() + SESSION_TTL_SECONDS * 1000", "getTime() + 30 * DAY_MS", [LINES]],
  ["year constant 30 days", R, "(365 * DAY_MS)", "(30 * DAY_MS)", [LINES, SESSIONS]],
  ["no lower case", R, "body.installId.toLowerCase()", "body.installId", [LINES]],
  ["server stores the plain id as hash", R, "digest(installId)", "installId", [LINES]],
];
for (const [index, [name, file, from, to, tests]] of mutants.entries()) {
  if (index % 2 !== shard) continue;
  const path = `${root}/${file}`;
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, from ? text.replace(from, () => to) : text);
  try {
    const run = spawnSync("../../node_modules/.bin/vitest", ["run", ...tests, "--maxWorkers=1"], { cwd: root, encoding: "utf8", timeout: 90_000 });
    const failed = [...new Set([...`${run.stdout}${run.stderr}`.matchAll(/FAIL .* > (.*)/g)].map((match) => match[1].slice(0, 90)))];
    console.log(`${run.status === 0 ? "GREEN" : "red  "}  ${name}${failed.length ? ` | ${failed.join(" | ")}` : ""}`);
  } finally {
    writeFileSync(path, text);
  }
}
