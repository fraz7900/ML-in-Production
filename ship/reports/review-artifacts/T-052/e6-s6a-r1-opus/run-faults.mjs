// Runs the two test files of S6a once for each of my faults, one after the other; one new log for each, and a summary.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { faults } from "./faults.mjs";
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const names = process.argv[2] === "all" ? Object.keys(faults) : process.argv.slice(2);
for (const name of names) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers=1", "--config", `${HERE}vitest.config.mjs`,
    "src/safety/erase/last-step"], { cwd: BACKEND, encoding: "utf8", env: { ...process.env, FAULT: name, NO_COLOR: "1" }, maxBuffer: 1e8 });
  const out = `${run.stdout}\n${run.stderr}`;
  writeFileSync(`${HERE}fault-${name}.log`, out, { flag: "wx" });
  const lines = out.split("\n");
  console.log(`\n== ${name}: exit ${run.status}, applied ${lines.filter((l) => l.startsWith("APPLIED")).length}, ${lines.find((l) => /^\s+Tests /.test(l))?.trim()}`);
  for (const line of lines.filter((l) => /^\s+×/.test(l))) console.log(line.slice(0, 170));
  for (const line of new Set(lines.filter((l) => /^(AssertionError|error:|Error:|TypeError)/.test(l)))) console.log(`   ${line.slice(0, 170)}`);
}
