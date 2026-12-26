// One vitest run, one worker, own database; the log can be read while it runs.
// node data/k3r2o/run.mjs <log name> <probe folder or "tests"> <fault> <file filters...>
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, openSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const [log, folder, fault, ...rest] = process.argv.slice(2);
const own = folder !== "tests";
const config = own ? ["--config", `${here}${folder}/vitest.config.mjs`] : ["--testTimeout=60000", "--hookTimeout=60000"];
const file = `${here}logs/${log}.log`;
const out = openSync(file, "w");
const { status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
  ["run", ...config, "--maxWorkers=1", "--no-file-parallelism", ...rest],
  { cwd: backend, stdio: ["ignore", out, out], timeout: 1_700_000,
    env: { ...process.env, ...(own ? { PROBES: "1" } : {}), FAULT: fault, NO_COLOR: "1", YAARIAN_TEST_DATABASE: "yaarian_k3r2o_test" } });
closeSync(out);
appendFileSync(file, `\nexit ${status}\n`);
console.log(`exit ${status}`);
