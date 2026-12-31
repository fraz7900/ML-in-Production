// Runs independent lanes at the same time under the one lock the caller holds: at most three server sets and one lane
// with the compiler and eslint. Starts nothing below 5 GB of free memory. Prints each output whole when it has ended.
// Usage: node data/h3b-review4/side-by-side.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const yaarian = `${root}projects/yaarian`;
const free = Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync("/proc/meminfo", "utf8"))[1]) / 1024 / 1024;
console.log(`free memory: ${free.toFixed(1)} GB`);
if (free < 5) throw new Error("too little free memory");
const lanes = [
  [["npx", ["--no-install", "tsx", "scripts/try-front-door.ts", "yaarian-backend:t051-h9a"], yaarian]],
  [["node", ["data/h3b-review4/faults.mjs", "cut-head"], root]],
  [["node", ["data/h3b-review4/faults.mjs", "cut-line-undone"], root]],
  [["npx", ["--no-install", "tsc", "-p", "scripts/tsconfig.json", "--noEmit"], yaarian],
    ["npx", ["--no-install", "eslint", "scripts/try-front-door.ts"], yaarian]],
];
const run = ([command, args, cwd]) => new Promise((resolve) => {
  const start = Date.now();
  const child = spawn(command, args, { cwd });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    console.log(`\n================ ${command} ${args.join(" ")}: exit ${code} after ${Math.round((Date.now() - start) / 1000)} s\n${out}`);
    resolve();
  });
});
await Promise.all(lanes.map(async (lane) => { for (const one of lane) await run(one); }));
