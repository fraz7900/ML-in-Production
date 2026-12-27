import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const cwd = here("./after/projects/yaarian/services/backend");
const vitest = here("./after/projects/yaarian/node_modules/.bin/vitest");
const env = {
  ...process.env,
  YAARIAN_TEST_DATABASE: "yaarian_f6f_test",
  TMPDIR: here("./tmp"),
  npm_config_cache: here("./npm-cache"),
  NODE_DISABLE_COMPILE_CACHE: "1",
};
const usage = "usage: erase check | dry-run | go-on [--yes]";
const cases = [
  { name: "listFailureSilent", args: ["--config", here("./list-fault.config.mjs"), "src/safety/erase/f6f.test.ts"],
    test: "warns when the query for due chats fails", expected: "erase_failed" },
  { name: "wrongArgExitZero", args: ["src/build.test.ts", "-t", "prints usage and exits 1"],
    env: { F6F_BUILT_FAULT: "wrongArgExitZero" }, test: "prints usage and exits 1", expected: '"status": 0' },
  { name: "wrongArgNoUsage", args: ["src/build.test.ts", "-t", "prints usage and exits 1"],
    env: { F6F_BUILT_FAULT: "wrongArgNoUsage" }, test: "prints usage and exits 1", expected: usage },
];

function countLoads(name) {
  try {
    return readFileSync(here("./fault-loads.log"), "utf8").split("\n").filter((line) => line.startsWith(name + " ")).length;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return 0;
  }
}

for (const testCase of cases) {
  const before = countLoads(testCase.name);
  const faultEnv = testCase.env ? { ...testCase.env, NODE_OPTIONS: `--import=${here("./built-fault.mjs")}` } : {};
  const run = spawnSync(vitest, ["run", "--no-fsModuleCache", "--maxWorkers", "1", ...testCase.args], {
    cwd, env: { ...env, ...faultEnv }, encoding: "utf8", timeout: 140_000,
  });
  const log = (run.stdout ?? "") + (run.stderr ?? "");
  writeFileSync(here(`./${testCase.name}.log`), log);
  const loads = countLoads(testCase.name) - before;
  const failedAsExpected = run.status === 1 && loads === 1 && log.includes(testCase.test) && log.includes(testCase.expected);
  console.log(testCase.name, `exit=${run.status} loads=${loads} expected failure=${failedAsExpected}`);
  if (!failedAsExpected) process.exitCode = 1;
}
