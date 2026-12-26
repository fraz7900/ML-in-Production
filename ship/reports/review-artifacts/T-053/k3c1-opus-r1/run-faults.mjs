// Runs the named faults one after the other, one test run at a time. `loaded` proves that the fault was in the module.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
for (const name of process.argv.slice(2)) {
  const file = `${here}../logs/fault.json`;
  writeFileSync(file, "{}");
  const from = Date.now();
  const { tests, only } = FAULTS[name];
  const { stderr, status, stdout } = spawnSync(`${backend}/../../node_modules/.bin/vitest`, ["run", "--config", `${here}vitest.config.mjs`,
    "--maxWorkers=2", "--fsModuleCache=false", "--reporter=json", `--outputFile=${file}`, ...(only ? ["-t", only] : []), ...tests],
  { cwd: backend, encoding: "utf8", timeout: 280_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FAULT: name } });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const failed = (report.testResults ?? []).flatMap((one) => one.assertionResults).filter((test) => test.status === "failed");
  console.log(JSON.stringify({ fault: name, loaded: [...new Set([...stderr.matchAll(/APPLIED (.*)/g)].map((m) => m[1]))], exit: status,
    passed: report.numPassedTests, failed: failed.length, seconds: Math.round((Date.now() - from) / 1000),
    red: failed.map((test) => `${test.title.slice(0, 90)} :: ${(test.failureMessages?.[0] ?? "").split("\n")[0].slice(0, 90)}`) }));
  if (!report.numPassedTests) console.log((stdout + stderr).slice(-600));
}
