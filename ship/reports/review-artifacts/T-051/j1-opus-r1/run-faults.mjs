// The control first, then one run for each fault, one after the other. A line for each: loaded, and which tests turned red.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
function run(fault, tests) {
  const from = Date.now();
  const file = here + "../logs/fault-report.json";
  writeFileSync(file, "{}");
  const { stdout, stderr, status, signal } = spawnSync(`${backend}/../../node_modules/.bin/vitest`,
    ["run", "--config", `${here}vitest.config.mjs`, "--fsModuleCache=false", "--reporter=json", "--outputFile=" + file, ...tests.map((test) => `src/${test}`)],
    { cwd: backend, encoding: "utf8", timeout: 400_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, FAULT: fault, YAARIAN_TEST_DATABASE: "yaarian_j1opus_test" } });
  const report = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const failed = (report.testResults ?? []).flatMap((file) => file.assertionResults.filter((test) => test.status === "failed").map((test) => test.title));
  console.log(JSON.stringify({ fault, tests: tests.join(), loaded: /APPLIED (.*)/.exec(stderr)?.[1] ?? null, exit: status, signal, passed: report.numPassedTests,
    skipped: report.numPendingTests, failed: failed.length, seconds: Math.round((Date.now() - from) / 1000), red: failed.map((title) => title.slice(0, 110)) }));
  if (report.numPassedTests === undefined) console.log(stdout.slice(-800), stderr.slice(-800));
}
const only = process.argv.slice(2);
if (only.length === 0) for (const test of new Set(Object.values(FAULTS).flatMap(({ tests }) => tests))) run("none", [test]);
for (const [name, { tests }] of Object.entries(FAULTS)) if (only.length === 0 || only.includes(name)) run(name, tests);
