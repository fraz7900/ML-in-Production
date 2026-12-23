// Takes one line out (or changes it) in the scratch copy, runs the three test files of this slice, puts it back.
// Usage: node mutants.mjs <copy>/services/backend
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const root = process.argv[2];
const SQL = "migrations/029_account_lines.sql";
const ROUTES = "src/auth/routes.ts";
const MUTANTS = [
  ["none", ROUTES, "", ""],
  ["registration back to 30 days", ROUTES, "+ SESSION_TTL_SECONDS * 1000)", "+ 30 * DAY_MS)"],
  ["renewal back to 30 days", ROUTES, "[session.tokenHash, SESSION_TTL_SECONDS]", "[session.tokenHash, 2592000]"],
  ["hash of the id as sent", ROUTES, "digest(installId)", "digest(body.installId)"],
  ["plain UPDATE instead of the rewrite", SQL, "ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;", "UPDATE accounts SET install_id = NULL;"],
  ["trigger keeps install_id", SQL, "  NEW.install_id := NULL;\n", ""],
  ["no trigger", SQL, /CREATE TRIGGER[\s\S]*?;\n/, ""],
  ["hash index not unique", SQL, "CREATE UNIQUE INDEX accounts_install_hash", "CREATE INDEX accounts_install_hash"],
  ["hash index not partial", SQL, " WHERE install_hash IS NOT NULL;\n\n", ";\n\n"],
  ["living-line index over closed ones too", SQL, " WHERE status <> 'closed'", ""],
  ["no accounts_by_line", SQL, /CREATE INDEX accounts_by_line.*\n/, ""],
  ["no sessions_by_account", SQL, /CREATE INDEX sessions_by_account.*\n/, ""],
  ["closed may keep a hash", SQL, " AND install_hash IS NULL AND install_id IS NULL", " AND install_id IS NULL"],
  ["closed may keep an install_id", SQL, " AND install_hash IS NULL AND install_id IS NULL", " AND install_hash IS NULL"],
  ["closed without closed_at", SQL, "(status = 'closed') = (closed_at IS NOT NULL)\n  AND ", ""],
];
for (const [name, file, from, to] of MUTANTS) {
  const path = `${root}/${file}`;
  const original = readFileSync(path, "utf8");
  const changed = original.replace(from, to);
  if (name !== "none" && changed === original) { console.log(`NOT APPLIED  ${name}`); continue; }
  writeFileSync(path, changed);
  try {
    const run = spawnSync("../../node_modules/.bin/vitest", ["run", "src/auth/account-lines.test.ts", "src/auth/session-routes.test.ts",
      "src/consent-migration.test.ts", "--maxWorkers=2"], { cwd: root, encoding: "utf8" });
    const failed = [...new Set([...run.stdout.matchAll(/^\s+× (.*?)(?: \d+ms)?$/gm)].map((match) => match[1].slice(0, 90)))];
    console.log(`${run.status === 0 ? "GREEN" : "red  "}  ${name}${failed.length ? `  <- ${failed.join(" | ")}` : ""}`);
  } finally {
    writeFileSync(path, original);
  }
}
