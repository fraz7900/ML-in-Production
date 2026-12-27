// One vitest run, one worker, own database. node data/k3c2-opus/run.mjs <log name> <probes|tests> <filters...>
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../../projects/yaarian/services/backend", import.meta.url).pathname;
const [log, kind, ...rest] = process.argv.slice(2);
mkdirSync(`${here}logs`, { recursive: true });
mkdirSync(`${here}tmp`, { recursive: true });
const file = `${here}logs/${log}.log`;
const out = openSync(file, "w");
const { status } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
  ["run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1", "--no-file-parallelism", ...rest],
  { cwd: backend, stdio: ["ignore", out, out], timeout: 1_700_000,
    env: { ...process.env, PROBES: kind === "probes" ? "1" : "", FAULT: "none", NO_COLOR: "1", TMPDIR: `${here}tmp`,
      YAARIAN_TEST_DATABASE: "yaarian_k3ro_test" } });
closeSync(out);
appendFileSync(file, `\nexit ${status}\n`);
console.log(`exit ${status}`);
