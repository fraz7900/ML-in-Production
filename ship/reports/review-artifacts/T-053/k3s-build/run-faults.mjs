import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { faults } from "./faults.mjs";

let count = 0;
let passed = 0;
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(faults)) {
  const [module, pattern] = faults[name];
  const run = spawnSync("bash", ["data/k3s/test.sh", "--config", "../../../../data/k3s/vitest.config.mts",
    "--reporter=verbose", "src/staff/k3s-menu.test.ts", "-t", pattern], {
    env: { ...process.env, K3S_FAULT: name }, encoding: "utf8",
  });
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  writeFileSync(`data/k3s/fault-${name}.log`, output);
  count++;
  const mark = `K3S_LOADED ${name} ${module}.ts`;
  if (run.status === 1 && output.includes(mark) && /FAIL .*k3s-menu\.test\.ts >/.test(output) && output.includes("AssertionError:")) {
    passed++;
    console.log(`${name}: ${mark}, assertion failed`);
  } else {
    console.error(`${name}: expected a marked load and a failing assertion; see fault-${name}.log`);
  }
}
console.log(`${passed}/${count} faults detected`);
if (passed !== count) process.exitCode = 1;
