// Runs the named faults side by side, one worker each; one new log for each.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { faults } from "./faults.mjs";
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const run = (name) => new Promise((resolve) => {
  const child = spawn("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers=1", "--config",
    `${HERE}vitest.config.mjs`, ...faults[name].tests], { cwd: BACKEND, env: { ...process.env, FAULT: name, NO_COLOR: "1" } });
  let out = "";
  child.stdout.on("data", (data) => { out += data; });
  child.stderr.on("data", (data) => { out += data; });
  child.on("close", (code) => {
    writeFileSync(`${HERE}fault-${name}.log`, out, { flag: "wx" });
    const lines = out.split("\n");
    console.log(`\n== ${name}: exit ${code}, applied ${lines.filter((l) => l.startsWith("APPLIED")).length}, ${lines.find((l) => /^\s+Tests /.test(l))?.trim()}`);
    for (const line of lines.filter((l) => /^\s+×/.test(l))) console.log(line.slice(0, 170));
    resolve();
  });
});
await Promise.all(process.argv.slice(2).map(run));
