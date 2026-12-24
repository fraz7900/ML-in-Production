// Runs missing.probe.ts with each fault that facts.test.ts did not notice: node survivors.mjs <part> <parts>
import { spawnSync } from "node:child_process";

const scratch = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s6a1a-opus-r1";
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend";
const all = ["bar-never-ends", "timed-bar-ignored", "bar-of-any-kind", "session-never-ends", "inactive-asker-signed-in", "five-count-held",
  "five-count-overdue", "five-count-ended", "asked-by-them-overdue", "day-count-skips-withdrawn", "blocks-forgotten", "line-block-forgotten",
  "asked-status-forgotten", "asked-adult-forgotten", "asker-adult-forgotten", "quiet-hours-minute"];
const [part, parts] = process.argv.slice(2).map(Number);
for (const name of all.filter((_, n) => n % parts === part)) {
  const run = spawnSync(`${backend}/../../node_modules/.bin/vitest`, ["run", "--config", `${scratch}/vitest.config.mjs`,
    "--fsModuleCache=false", "missing.probe.ts"], { cwd: backend, env: { ...process.env, FAULT: name, NO_COLOR: "1" }, encoding: "utf8" });
  const text = run.stdout + run.stderr;
  const failed = [...new Set([...text.matchAll(/FAIL\s+\S+ > (.*)/g)].map((m) => m[1].slice(0, 70)))].join(" | ");
  console.log(`${name.padEnd(28)} ${run.status === 0 ? "GREEN" : "red"} ${/Tests\s+(.*)/.exec(text)?.[1] ?? "no test ran"} ${failed}`);
}
