// Waits for run-rest.mjs, then the last runs of the review, one after the other.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const summary = join(here, "last-summary.txt");
const SIDES = ["src/safety/erase/ended", "src/safety/erase/chat-step", "src/safety/erase/reports-by-line"];
const RUNS = [
  ["starts", {}, ["start-setting.probe", "src/calls-off.test", "src/auth/invitations.test", "src/config-livekit", "src/settings-list"]],
  ["asked-a-2", { FAULT: "forGoodNoAskedA" }, SIDES],
  ["closed-b-2", { FAULT: "forGoodNoClosedB" }, SIDES],
  ["asked-a-3", { FAULT: "forGoodNoAskedA" }, SIDES],
  ["closed-b-3", { FAULT: "forGoodNoClosedB" }, SIDES],
];
writeFileSync(summary, "");
while (!readFileSync(join(here, "rest-summary.txt"), "utf8").includes("END")) await new Promise((done) => setTimeout(done, 2_000));
for (const [name, env, tests] of RUNS) {
  const run = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", join(here, "vitest.config.mjs"), ...tests],
    { env: { ...process.env, ...env }, encoding: "utf8", timeout: 300_000, maxBuffer: 100_000_000 });
  const out = run.stdout + run.stderr;
  writeFileSync(join(here, `run-${name}.log`), out);
  const red = [...new Set([...out.matchAll(/FAIL\s+(.*)/g)].map((m) => m[1].slice(0, 200)))];
  appendFileSync(summary, `${name}: exit ${run.status} files ${/Test Files\s+(.*)/.exec(out)?.[1]} tests ${/ Tests\s+(.*)/.exec(out)?.[1]}\n${red.map((r) => `    ${r}\n`).join("")}`);
}
appendFileSync(summary, "END\n");
