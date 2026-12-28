// One planted fault at a time against the slice's own tests. node run-faults.mjs <tests, comma separated> <fault>...
// p-faults are planted in the child process of the cut test, through a loader of Node (child-register.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";

const mine = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/t052-s6b2a1r2-o";
const backend = `${mine}/../../projects/yaarian/services/backend`;
const [tests, ...names] = process.argv.slice(2);
for (const name of names) {
  const child = name.startsWith("p"), mark = `${mine}/mark-${name}-${Date.now()}.txt`;
  const env = { ...process.env, SUITE: "1", MARK: mark,
    ...(child ? { CHILD_FAULT: name, NODE_OPTIONS: `--import=${mine}/child-register.mjs` } : { FAULT: name }) };
  const ran = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2", "--config", `${mine}/vitest.config.ts`,
    ...tests.split(",").map((test) => `src/safety/erase/${test}.test.ts`)], { cwd: backend, env, encoding: "utf8", timeout: 280_000, maxBuffer: 1e8 });
  const out = `${ran.stdout}${ran.stderr}`;
  const loaded = existsSync(mark) ? readFileSync(mark, "utf8").trim().split("\n").length : 0;
  const lines = [...new Set(out.split("\n").filter((line) => /^\s+×|Tests  |AssertionError|SyntaxError|syntax error|ReferenceError|TypeError|Error: /.test(line)).map((line) => line.trim().slice(0, 230)))];
  console.log(`${ran.status === 0 ? "GREEN" : "RED  "} ${name} loaded=${loaded} ${FAULTS[name][0]}: ${FAULTS[name][1]}\n   ${lines.slice(0, 9).join("\n   ")}`);
}
