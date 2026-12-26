// The remaining runs of the review, one after the other, each with its own log in this folder.
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const summary = join(here, "rest-summary.txt");
const MAINTENANCE = ["src/backend.test", "src/notice-log", "src/ready.test", "src/ring-sweep", "src/attendance.test", "src/calls-closing",
  "src/occupancy-start", "src/webhook-close.test", "src/talk/retention", "src/talk/whole-way", "src/auth/delete-account"];
const RUNS = [
  ["real-app", {}, ["real-app.probe"]],
  ["filled", {}, ["filled.probe"]],
  ["lock-scans", {}, ["src/lock-sites.pstatic-s5d2", "src/lock-sites.safety-s5a", "src/lock-sites.alias-sides", "src/lock-sites.one-live-call",
    "src/lock-sites.round2-astra", "src/lock-sites.staff", "src/lock-sites.test"]],
  ["staff", {}, ["src/staff"]],
  ["close-delete-migrations", {}, ["src/auth/", "src/upgrade.test", "src/migration-loader", "src/call-refs", "src/account-created-at",
    "src/t041-s5h-block-answer", "src/config.test", "src/build.test", "src/logging", "src/talk-log-words"]],
  ["maintenance", {}, MAINTENANCE],
  ["maintenance-appNoStart", { FAULT: "appNoStart" }, MAINTENANCE],
  ["maintenance-appAlwaysChats", { FAULT: "appAlwaysChats" }, MAINTENANCE],
  ["maintenance-appNoClose", { FAULT: "appNoClose" }, MAINTENANCE],
];
writeFileSync(summary, "");
for (const [name, env, tests] of RUNS) {
  const run = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", join(here, "vitest.config.mjs"), ...tests],
    { env: { ...process.env, ...env }, encoding: "utf8", timeout: 600_000, maxBuffer: 100_000_000 });
  const out = run.stdout + run.stderr;
  writeFileSync(join(here, `run-${name}.log`), out);
  const red = [...new Set([...out.matchAll(/FAIL\s+(.*)/g)].map((m) => m[1].slice(0, 200)))];
  appendFileSync(summary, `${name}: exit ${run.status} files ${/Test Files\s+(.*)/.exec(out)?.[1]} tests ${/ Tests\s+(.*)/.exec(out)?.[1]} ${/Duration\s+(\S+)/.exec(out)?.[1]}\n${red.map((r) => `    ${r}\n`).join("")}`);
}
appendFileSync(summary, "END\n");
