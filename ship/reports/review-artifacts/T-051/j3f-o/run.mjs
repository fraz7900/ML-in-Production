// node run.mjs <lane a|b> : every second fault, one after the other, one worker, own database for the lane.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { faults } from "./faults.mjs";

const lane = process.argv[2];
const only = process.argv.slice(3);
const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const names = only.length ? only : Object.keys(faults).filter((_, i) => i % 2 === (lane === "a" ? 0 : 1));
for (const name of names) {
  const t = Date.now();
  const r = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", `${here}vitest.config.mjs`,
    "--maxWorkers=1", faults[name][3]], { cwd: root, encoding: "utf8", timeout: 90_000, env: { ...process.env, LANE: lane, FAULT: name,
    YAARIAN_TEST_DATABASE: lane === "a" ? "yaarian_j3fo_test" : "yaarian_j3fo_b_test" } });
  const out = r.stdout + r.stderr;
  writeFileSync(`${here}logs/fault-${name}.log`, out);
  const failed = [...new Set([...out.matchAll(/^.*FAIL.*> (.*)$/gm)].map((m) => m[1].slice(0, 70)))];
  console.log(`${r.status === 0 ? "GREEN" : r.status === 1 ? "RED" : `OTHER ${r.status}/${r.signal}`} | ${name} | loaded=${out.includes(`LOADED ${name}`)} | ${/Tests .*/.exec(out)?.[0]} | ${Date.now() - t} ms | ${failed.join(" ;; ")}`);
}
