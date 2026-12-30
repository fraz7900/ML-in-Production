// Plants one fault at a time in src/staff/waiting.ts, runs waiting.test.ts, says which tests are red, and puts the file back.
// Run under the lock, from services/backend.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/staff/waiting.ts";
const good = readFileSync(FILE, "utf8");
const faults = [
  ["opened reports counted", "closed_at IS NULL AND opened_at IS NULL", "closed_at IS NULL"],
  ["closed reports counted", "closed_at IS NULL AND opened_at IS NULL", "opened_at IS NULL"],
  ["a category forgotten", "URGENT]))!", "URGENT.slice(1)]))!"],
  ["youngest instead of oldest", "min(created_at)", "max(created_at)"],
  ["oldest includes the reader's", "min(created_at) FILTER (WHERE target <> ALL($1))", "min(created_at)"],
  ["negative age", "GREATEST(0, floor(", "(floor("],
  ["not read only", `await db.query("SET TRANSACTION READ ONLY");`, ""],
  ["only the present account", "await ownIds(db, { staff: \"\", ...account !== undefined && { account } })", "account ? [account] : []"],
  ["about_reader alarms", "code: waiting ? 1 : 0", "code: waiting + mine ? 1 : 0"],
  ["could not look is exit 1", "process.exitCode = 2", "process.exitCode = 1"],
  ["error text printed", `: "look_failed");\n  } finally`, ": String(error));\n  } finally"],
  ["limit 6 s", "LOOK_BUDGET_MS = 2_000", "LOOK_BUDGET_MS = 6_000"],
  ["no listeners for a cut", `  pool.on("connect", (client) => client.on("error", () => undefined));\n  pool.on("error", () => undefined);\n`, ""],
];
const only = process.argv.slice(2).map(Number);
try {
  for (const [i, [name, from, to]] of faults.entries()) {
    if (only.length && !only.includes(i)) continue;
    if (good.split(from).length !== 2) { console.log(`${i} ${name}: NOT PLANTED`); continue; }
    writeFileSync(FILE, good.replace(from, () => to));
    const run = spawnSync("npx", ["vitest", "run", "src/staff/waiting.test.ts", "--maxWorkers=2", "--reporter=default"],
      { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    const all = run.stdout + run.stderr;
    const red = [...new Set([...all.matchAll(/^\s*FAIL\s+.*? > (.*)$/gm)].map((m) => m[1].split(" > ").pop()))];
    const why = [...new Set([...all.matchAll(/^((?:AssertionError|Error|error|TypeError|SyntaxError)\b.*)$/gm)].map((m) => m[1].slice(0, 110)))];
    console.log(`${i} ${name}: exit ${run.status}, ${/Tests\s+(.*)/.exec(all)?.[1]} ${JSON.stringify(red)} ${JSON.stringify(why.slice(0, 2))}`);
  }
} finally {
  writeFileSync(FILE, good);
}
