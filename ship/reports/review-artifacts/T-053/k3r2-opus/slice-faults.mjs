// Planted faults one by one: one test run at a time, one worker, and a red fault stops at its first red test (--bail=1).
// A green one still runs every test listed for it. node data/k3r2o/slice-faults.mjs <log> <fault names, or all>
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./k3/faults-r2.mjs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const [log, ...names] = process.argv.slice(2);
const file = `${here}logs/${log}.log`;
writeFileSync(file, "");
for (const name of names[0] === "all" ? Object.keys(FAULTS) : names) {
  const from = Date.now();
  const { stdout, stderr, status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
    ["run", "--config", `${here}k3/vitest.config.mjs`, "--project", `fault-${name}`, "--maxWorkers=1", "--no-file-parallelism", "--bail=1"],
    { cwd: backend, encoding: "utf8", timeout: 400_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, FAULT_SET: "faults-r2", NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_k3r2o_test" } });
  const all = stdout + stderr;
  const red = /FAIL\s+(.*)/.exec(all)?.[1] ?? "";
  const loaded = all.includes(`APPLIED ${name} `);
  appendFileSync(file, `${loaded ? "loaded" : "NOT LOADED"} ${status === 0 ? "GREEN" : red ? "red  " : "ERROR"} ${name} ${Math.round((Date.now() - from) / 1000)}s ${red.slice(0, 170)}${status !== 0 && !red ? all.slice(-300) : ""}\n`);
}
