// node faults-run.mjs [mine:]<fault> ... : one vitest run after the other; with `mine:` my own tests instead of the slice's.
import { spawnSync } from "node:child_process";

for (const arg of process.argv.slice(2)) {
  const mine = arg.startsWith("mine:"), fault = arg.replace("mine:", "");
  const files = mine ? ["src/safety/erase/loop-all.test.ts", "-t", "Opus"]
    : ["src/safety/erase/loop-all.test.ts", "src/safety/erase/call-step.test.ts"];
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2", "--reporter=verbose", "--silent=false",
    "--config", "../../../../data/t052-s6bb2-o/review.mjs", "--root", ".", ...files],
  { encoding: "utf8", timeout: 300_000, env: { ...process.env, FAULT: fault, ...(mine && { MINE: "mine" }) } });
  const out = `${run.stdout}${run.stderr}`;
  const lines = [...new Set(out.split("\n").filter((line) => /^\s+×|^\s*(AssertionError|Error|error):?|AssertionError|Tests  |syntax error|FAIL .*\[/.test(line))
    .map((line) => line.trim().slice(0, 200)))];
  console.log(`${run.status ? "RED  " : "GREEN"} ${arg} planted=${out.includes(`PLANTED ${fault}`)}\n   ${lines.slice(0, 16).join("\n   ")}`);
}
