// One vitest run, one worker, own database, file cache off. node data/k3stack-o/run.mjs <log> <folder|tests> <fault|none> <filters...>
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const [log, folder, fault, ...rest] = process.argv.slice(2);
mkdirSync(`${here}logs`, { recursive: true });
mkdirSync(`${here}tmp`, { recursive: true });
const own = folder !== "tests";
const config = own ? ["--config", `${here}${folder}/vitest.config.mjs`] : ["--testTimeout=60000", "--hookTimeout=60000"];
const file = `${here}logs/${log}.log`;
const out = openSync(file, "w");
const { status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
  ["run", ...config, "--maxWorkers=1", "--no-file-parallelism", ...rest],
  { cwd: backend, stdio: ["ignore", out, out], timeout: 1_700_000,
    env: { ...process.env, ...(own ? { PROBES: "1" } : {}), FAULT: fault, NO_COLOR: "1", TMPDIR: `${here}tmp`,
      VITEST_FS_MODULE_CACHE: "false", YAARIAN_TEST_DATABASE: "yaarian_k3ro_test" } });
closeSync(out);
appendFileSync(file, `\nexit ${status}\n`);
console.log(`exit ${status}`);
