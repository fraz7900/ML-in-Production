// Runs retention.test.ts once for each fault, WIDTH at a time. A fault that no test notices is printed as SURVIVED.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

import { FAULTS } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = `${HERE}../../projects/yaarian/services/backend`;
const WIDTH = 3;
const wanted = process.argv.slice(2);
const queue = ["none", ...Object.keys(FAULTS)].filter((name) => !wanted.length || wanted.includes(name));

function run(name) {
  return new Promise((resolve) => {
    const env = { ...process.env, ...(name === "none" ? {} : { FAULT: name }) };
    const child = spawn(`${HERE}../../projects/yaarian/node_modules/.bin/vitest`, ["run", "--config", `${HERE}vitest.config.mjs`,
      "--fsModuleCache=false", "--maxWorkers=1", "src/talk/retention.test.ts"], { cwd: BACKEND, env });
    let out = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stderr.on("data", (data) => { out += data; });
    child.on("close", (code) => {
      writeFileSync(`${HERE}fault-${name}.log`, out);
      const plain = out.replaceAll(/\u001b\[[0-9;]*m/g, "");
      const failed = [...new Set([...plain.matchAll(/FAIL .*? > (.*)/g)].map((match) => match[1]))];
      const applied = name === "none" || plain.includes(`APPLIED ${name}`);
      console.log(`${name}: ${applied ? "" : "NOT APPLIED "}${code === 0 ? "SURVIVED/green" : "RED"} ${failed.join(" | ")}`);
      resolve();
    });
  });
}

await Promise.all(Array.from({ length: WIDTH }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) await run(name);
}));
