// Runs the faults of one share, one after the other, with one worker: three shares at once are three workers.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const here = new URL(".", import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const [share, shares, ...only] = process.argv.slice(2);
const names = only.length ? only : Object.keys(FAULTS);
for (const [index, name] of names.entries()) {
  if (index % Number(shares) !== Number(share)) continue;
  const file = `${here}../logs/fault-${share}.json`;
  writeFileSync(file, "{}");
  const from = Date.now();
  const { stderr, status, stdout } = spawnSync(`${backend}/../../node_modules/.bin/vitest`, ["run", "--config", `${here}vitest.config.mjs`,
    "--maxWorkers=1", "--fsModuleCache=false", "--reporter=json", `--outputFile=${file}`, ...FAULTS[name].tests],
  { cwd: backend, encoding: "utf8", timeout: 200_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FAULT: name } });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const failed = (report.testResults ?? []).flatMap((one) => one.assertionResults).filter((test) => test.status === "failed");
  console.log(JSON.stringify({ fault: name, loaded: [...new Set([...stderr.matchAll(/APPLIED (.*)/g)].map((m) => m[1]))], exit: status,
    passed: report.numPassedTests, failed: failed.length, seconds: Math.round((Date.now() - from) / 1000),
    red: failed.map((test) => `${test.title.slice(0, 90)} :: ${(test.failureMessages?.[0] ?? "").split("\n")[0].slice(0, 90)}`) }));
  if (!report.numPassedTests) console.log((stdout + stderr).slice(-600));
}
