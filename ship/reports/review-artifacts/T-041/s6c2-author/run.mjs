// node run.mjs FAULTS-FILE [name...]: each fault alone, against its own test files. A line for each: red or GREEN.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const HERE = new URL(".", import.meta.url).pathname;
const YAARIAN = `${HERE}../../projects/yaarian`;
const file = resolve(HERE, process.argv[2]);
const { FAULTS } = await import(file);
for (const name of process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(FAULTS)) {
  const run = spawnSync(`${YAARIAN}/node_modules/.bin/vitest`,
    ["run", "--config", `${HERE}vitest.config.mjs`, "--fsModuleCache=false", "--maxWorkers=2", ...FAULTS[name].tests],
    { cwd: `${YAARIAN}/services/backend`, env: { ...process.env, FAULTS: file, FAULT: name }, encoding: "utf8" });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`${HERE}${name}.log`, out);
  const failed = [...out.matchAll(/^\s+× (.*?)(?: \d+ms)?$/gm)].map((found) => found[1]);
  console.log(name, run.status === 0 ? "GREEN" : "red", out.includes("APPLIED ") ? "" : "NOT APPLIED",
    failed.length, failed.slice(0, 2).join(" | "));
}
