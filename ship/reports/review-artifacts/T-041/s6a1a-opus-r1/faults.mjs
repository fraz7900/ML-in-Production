// Runs the slice's own test once for each fault of faults.json (in memory), and says which ones no test notices.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const scratch = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s6a1a-opus-r1";
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend";
const all = Object.keys(JSON.parse(readFileSync(`${scratch}/faults.json`, "utf8")));
const [part, parts] = process.argv.slice(2).map(Number);
const names = all.filter((_, n) => n % parts === part);
const lines = [];
for (const name of part === 0 ? ["", ...names] : names) {
  const run = spawnSync(`${backend}/../../node_modules/.bin/vitest`, ["run", "--config", `${scratch}/vitest.config.mjs`,
    "--fsModuleCache=false", "src/talk/facts.test.ts"],
  { cwd: backend, env: { ...process.env, FAULT: name, NO_COLOR: "1" }, encoding: "utf8" });
  const text = run.stdout + run.stderr;
  const tests = /Tests\s+(.*)/.exec(text)?.[1] ?? "no test ran";
  const first = [...text.matchAll(/FAIL\s+(.*)/g)].map((m) => m[1]).slice(0, 2).join(" | ");
  lines.push(`${(name || "(no fault)").padEnd(28)} ${run.status === 0 ? "GREEN" : "red  "} ${tests} ${first}`);
}
writeFileSync(`${scratch}/faults-${part}.txt`, `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
