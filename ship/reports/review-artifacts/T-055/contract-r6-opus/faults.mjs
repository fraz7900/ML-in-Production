// Runs the bio test once per planted fault, four at a time; says whether the fault was loaded and which tests went red.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { FAULTS } from "./fault-list.mjs";
const here = (name) => new URL(name, import.meta.url).pathname;
const shared = here("../../projects/yaarian/packages/shared/");
const text = readFileSync(`${shared}src/bio.ts`, "utf8");
const unfit = Object.entries(FAULTS).filter(([, [, old]]) => text.split(old).length !== 2).map(([name]) => name);
console.log(`${Object.keys(FAULTS).length} faults, not fitting once: ${unfit.join(" ") || "none"}`);
if (process.argv[2] === "check") process.exit(0);
writeFileSync(here("./loaded.txt"), "");
const run = (name) => new Promise((done) => {
  const child = spawn(here("../../projects/yaarian/node_modules/.bin/vitest"), ["run", "--config", here("./vitest.config.mjs")],
    { cwd: shared, env: { ...process.env, FAULT: name, NO_COLOR: "1" } });
  let out = "";
  child.stdout.on("data", (part) => { out += part; });
  child.stderr.on("data", (part) => { out += part; });
  child.on("close", (code) => done([name, code, /Tests  .*/u.exec(out)?.[0] ?? out.slice(-400),
    /does not fit|SyntaxError|Transform failed/u.test(out), [...new Set([...out.matchAll(/ FAIL .*? > .*? > (.*)/gu)].map((one) => one[1].slice(0, 70)))]]));
});
const queue = ["none", ...Object.keys(FAULTS).filter((one) => !unfit.includes(one))];
const results = [];
await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length > 0) results.push(await run(queue.shift())); }));
const loaded = readFileSync(here("./loaded.txt"), "utf8").split("\n");
const count = {};
for (const [name, code, tests, broken, red] of results) {
  // A red time test alone may be the load of this machine, not the fault.
  const onlyTime = red.length > 0 && red.every((one) => one.startsWith("answers at once"));
  const state = broken ? "BROKEN" : code === 0 ? (name === "none" ? "green" : "MISSED") : onlyTime ? "time" : "caught";
  count[state] = (count[state] ?? 0) + 1;
  console.log(`${state.padEnd(7)} ${loaded.includes(name) ? "loaded" : "-     "} ${name.padEnd(17)} ${tests}  ${red.slice(0, 2).join(" | ")}`);
}
console.log(JSON.stringify(count));
