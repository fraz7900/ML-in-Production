// Runs the tests named for each fault, one run at a time (other reviewers use the same database). Names on the command line
// choose faults. A fault that no test notices is printed as SURVIVED.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

import { FAULTS } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = `${HERE}../../projects/yaarian/services/backend`;
const VITEST = `${HERE}../../projects/yaarian/node_modules/.bin/vitest`;
const wanted = process.argv.slice(2);
for (const [name, { tests }] of Object.entries(FAULTS).filter(([key]) => !wanted.length || wanted.includes(key))) {
  const { status, stdout, stderr } = spawnSync(VITEST, ["run", "--config", `${HERE}vitest.config.mjs`, "--fsModuleCache=false",
    "--maxWorkers=3", ...tests], { cwd: BACKEND, env: { ...process.env, FAULT: name }, encoding: "utf8", maxBuffer: 1 << 26 });
  const out = stdout + stderr;
  writeFileSync(`${HERE}fault-${name}.log`, out);
  const plain = out.replaceAll(/\u001b\[[0-9;]*m/g, "");
  const failed = [...new Set([...plain.matchAll(/FAIL .*? > (.*)/g)].map((match) => match[1]))];
  console.log(`${name}: ${plain.includes(`APPLIED ${name}`) ? "" : "NOT APPLIED "}${status === 0 ? "SURVIVED" : "RED"} (${failed.length}) ${failed.slice(0, 4).join(" | ").slice(0, 500)}`);
}
