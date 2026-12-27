// One vitest run, one worker, own database, file cache off.
// node data/k3r-o/run.mjs <log> <config relative to here | tests> <PROBE value | -> <filters...>
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const [log, config, probe, ...rest] = process.argv.slice(2);
mkdirSync(`${here}logs`, { recursive: true });
mkdirSync(`${here}tmp`, { recursive: true });
const file = `${here}logs/${log}.log`;
const out = openSync(file, "w");
const env = { ...process.env, PROBES: "1", NO_COLOR: "1", TMPDIR: `${here}tmp`, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1",
  VITEST_FS_MODULE_CACHE: "false", YAARIAN_TEST_DATABASE: "yaarian_k3ro_test" };
delete env.DATABASE_URL;
if (probe !== "-") env.PROBE = probe;
const { status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
  ["run", ...(config === "tests" ? ["--testTimeout=60000"] : ["--configLoader", "native", "--config", here + config]),
    "--maxWorkers=1", "--no-file-parallelism", "--reporter=verbose", ...rest],
  { cwd: backend, stdio: ["ignore", out, out], timeout: 1_700_000, env });
closeSync(out);
appendFileSync(file, `\nexit ${status}\n`);
const text = readFileSync(file, "utf8");
console.log(text.split("\n").filter((l) => /^\s*(✓|×|↓)|Tests  |^exit|AssertionError|Error:/.test(l)).slice(0, 120).join("\n"));
