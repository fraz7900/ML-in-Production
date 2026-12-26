import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./fault-list.mjs";
const here = (name) => new URL(name, import.meta.url).pathname;
const shared = here("../../projects/yaarian/packages/shared/");
writeFileSync(here("./loaded.txt"), "");
const run = (name) => new Promise((done) => {
  const child = spawn(here("../../projects/yaarian/node_modules/.bin/vitest"), ["run", "--config", here("./vitest.config.mjs")],
    { cwd: shared, env: { ...process.env, FAULT: name, NO_COLOR: "1" } });
  let out = "";
  child.stdout.on("data", (part) => { out += part; });
  child.stderr.on("data", (part) => { out += part; });
  child.on("close", (code) => done([name, code, /Tests  .*/u.exec(out)?.[0] ?? out.slice(-400), /does not fit|SyntaxError|Transform failed/u.test(out)]));
});
const queue = ["none", ...Object.keys(FAULTS)];
const results = [];
await Promise.all([1, 2, 3].map(async () => { while (queue.length > 0) results.push(await run(queue.shift())); }));
const loaded = readFileSync(here("./loaded.txt"), "utf8").split("\n");
for (const [name, code, tests, broken] of results) {
  const state = broken ? "BROKEN" : code === 0 ? (name === "none" ? "green" : "MISSED") : "caught";
  console.log(`${state.padEnd(7)} ${loaded.includes(name) ? "loaded" : "-     "} ${name.padEnd(16)} ${tests}`);
}
