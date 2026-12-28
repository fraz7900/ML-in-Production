// node run.mjs <log> [NAME=value ...] [-- vitest args]: one Vitest run with plant.mjs, one worker, from services/backend.
import { spawnSync } from "node:child_process";
import { openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [name, ...rest] = process.argv.slice(2);
const cut = rest.includes("--") ? rest.indexOf("--") : rest.length;
const env = Object.fromEntries(rest.slice(0, cut).map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
if (env.PROBE) env.PROBE = join(here, env.PROBE);
const args = rest.slice(cut + 1);
const file = join(here, `${name}.log`);
const log = openSync(file, "w");
const { status } = spawnSync("../../node_modules/.bin/vitest", ["run", ...(env.PLAIN ? [] : ["--config", join(here, "plant.mjs")]), "--no-fsModuleCache",
  "--maxWorkers", "1", "--reporter", "verbose", ...(args.some((arg) => arg.includes("src/")) ? [] : [`src/${env.TARGET ?? "t1-ended-pair.test.ts"}`]), ...args], {
  cwd: join(here, "../../projects/yaarian/services/backend"), stdio: ["ignore", log, log],
  env: { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052t1r2o_test", FORCE_COLOR: "0", NO_COLOR: "1", ...env },
});
const lines = readFileSync(file, "utf8").split("\n").filter((line) => /LOADED| × |AssertionError|^\w*Error:|Tests  |SEEN:/.test(line));
console.log(`== ${name}: exit ${status}\n${[...new Set(lines)].join("\n").slice(0, 9000)}`);
