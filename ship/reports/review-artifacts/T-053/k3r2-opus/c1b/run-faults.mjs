// Planted faults of round 2 against the builder's tests, one test run at a time, one worker. Loaded is proven by APPLIED.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const lines = [];
for (const name of process.argv.slice(2)) {
  const file = `${here}../logs/fault.json`;
  writeFileSync(file, "{}");
  const { tests } = FAULTS[name];
  const { stderr, stdout } = spawnSync(`${backend}/../../node_modules/.bin/vitest`, ["run", "--config", `${here}vitest.config.mjs`,
    "--maxWorkers=1", "--no-file-parallelism", "--reporter=json", `--outputFile=${file}`, ...tests],
  { cwd: backend, encoding: "utf8", timeout: 400_000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PROBES: "", FAULT: name, YAARIAN_TEST_DATABASE: "yaarian_k3r2o_test" } });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const failed = (report.testResults ?? []).flatMap((one) => one.assertionResults).filter((test) => test.status === "failed");
  lines.push(`${/APPLIED/.test(stderr) ? "loaded" : "NOT LOADED"} ${failed.length ? "red  " : "GREEN"} ${name} passed ${report.numPassedTests} failed ${failed.length} ${failed.map((t) => t.title.slice(0, 70)).join(" | ")}`);
  if (!report.numPassedTests) lines.push((stdout + stderr).slice(-500));
  writeFileSync(`${here}../logs/c1b-faults.log`, `${lines.join("\n")}\n`);
}
console.log(lines.join("\n"));
