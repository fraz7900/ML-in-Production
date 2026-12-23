// The author's tests on ONE core that is shared with a busy loop (two processes in all).
// Usage: busy.mjs <core> <seconds> [name pattern]   Repeats the run until the time is over; prints what turned red.
import { spawn, spawnSync } from "node:child_process";
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const [, , core, seconds, pattern] = process.argv;
const loop = spawn("taskset", ["-c", core, "node", "-e", `const end = Date.now() + ${(Number(seconds) + 40) * 1000}; while (Date.now() < end);`]);
const until = Date.now() + Number(seconds) * 1000;
let runs = 0, red = 0;
try {
  do {
    const args = ["-c", core, `${root}projects/yaarian/node_modules/.bin/tsx`, "--test"];
    if (pattern) args.push(`--test-name-pattern=${pattern}`);
    args.push(`${root}projects/yaarian/scripts/phone-test-delay.test.ts`);
    const { status, stdout } = spawnSync("taskset", args, { encoding: "utf8", timeout: 90_000 });
    runs++;
    if (status !== 0) { red++; console.log("RED", [...stdout.matchAll(/^\s*✖ (.+)$/gm)].map((m) => m[1]).slice(0, 4).join(" | "), [...stdout.matchAll(/-?\d+ ms is not within [\d.]+/g)].map((m) => m[0])[0] ?? ""); }
    else if (runs === 1) console.log(stdout.split("\n").filter((l) => /^. (tests|pass|fail|skipped|duration)/.test(l)).join("; "));
  } while (Date.now() < until);
} finally { loop.kill(); }
console.log(`${pattern ?? "all tests"}: ${runs} runs on one core with a busy loop, red ${red}`);
