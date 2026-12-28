// node half.mjs <0|1>: runs one half of files.txt with one worker, from services/backend. Two halves share no file.
import { spawnSync } from "node:child_process";
import { openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const half = Number(process.argv[2]);
const backend = join(here, "../../projects/yaarian/services/backend");
const files = readFileSync(join(here, "files.txt"), "utf8").trim().split("\n").filter((_, index) => index % 2 === half);
const log = openSync(join(here, `half-${half}.log`), "w");
const { status } = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "1", ...files], {
  cwd: backend, stdio: ["ignore", log, log],
  env: { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052t1o_test", FORCE_COLOR: "0" },
});
console.log(`half ${half}: ${files.length} files, exit ${status}`);
