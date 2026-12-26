// node run.mjs <lane a|b> [fault ...] | node run.mjs <lane> clean <test file ...>: one worker, own database for each lane.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lanes } from "./faults.mjs";

const [lane, ...only] = process.argv.slice(2);
const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const marks = () => (existsSync(`${here}logs/loaded.txt`) ? readFileSync(`${here}logs/loaded.txt`, "utf8") : "");
function run(label, args, extra) {
  const from = Date.now();
  const r = spawnSync(process.execPath, ["../../node_modules/vitest/vitest.mjs", "run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1", "--reporter=verbose", ...args],
    { cwd: root, encoding: "utf8", timeout: 170_000, env: { ...process.env, LANE: lane, FAULT: "", ...extra,
      YAARIAN_TEST_DATABASE: lane === "a" ? "yaarian_j3go_test" : "yaarian_j3go_b_test" } });
  const out = r.stdout + r.stderr;
  writeFileSync(`${here}logs/${label}.log`, out);
  const why = [...new Set([...out.matchAll(/^\s*(?:AssertionError|Error): .*$/gm)].map((m) => m[0].trim().slice(0, 110)))];
  console.log(`${r.status === 0 ? "GREEN" : r.status === 1 ? "RED" : `OTHER ${r.status}/${r.signal}`} | ${label} | ${/Tests .*/.exec(out)?.[0]} | ${Date.now() - from} ms | ${why.join(" ;; ")}`);
}
if (only[0] === "clean") run(`clean-${lane}`, only.slice(1), {});
else for (const name of only.length ? only : Object.keys(lanes[lane])) {
  const [file, , , test, filter] = lanes[lane][name];
  const before = marks().length;
  const index = file === "index";
  run(name, [test, ...(filter ? ["-t", filter] : [])], index ? { INDEX_FAULT: name, NODE_OPTIONS: `--import ${here}preload.mjs` } : { FAULT: name });
  console.log(`   loaded=${marks().slice(before).includes(`LOADED ${name}`)}`);
}
