// Runs jest once in the scratch copy. Usage: node run.mjs PATTERN CACHE [SEED RUNS [trace]]
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [pattern, cache, seed, runs, trace] = process.argv.slice(2);
const env = { ...process.env, ...(seed ? { SEED: seed, RUNS: runs } : {}), ...(trace ? { TRACE: "1" } : {}) };
const { stdout, stderr } = spawnSync(join(here, "../../projects/yaarian/node_modules/.bin/jest"),
  [`--cacheDirectory=${join(here, "cache", cache)}`, "--maxWorkers=4", pattern],
  { cwd: join(here, "copies/app/apps/mobile"), encoding: "utf8", env, maxBuffer: 1 << 28 });
process.stdout.write(stdout + stderr);
