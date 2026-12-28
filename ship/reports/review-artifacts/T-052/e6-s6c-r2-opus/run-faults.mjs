// node run-faults.mjs <new outfile> <test file> <fault> [fault...]   (from services/backend). One fault at a time, one worker.
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [out, file, ...names] = process.argv.slice(2);
if (existsSync(join(here, out))) throw new Error(`${out} exists`);
const lines = [];
const say = (line) => { console.log(line); lines.push(line); writeFileSync(join(here, out), `${lines.join("\n")}\n`); };
for (const name of names) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--config", join(here, "vitest.config.mjs"), file],
    { encoding: "utf8", env: { ...process.env, FAULT: name === "none" ? "" : name, YAARIAN_TEST_DATABASE: "yaarian_t052s6cd_test" } });
  const text = (run.stdout + run.stderr).replace(/\u001b\[[0-9;]*m/g, "");
  const pick = (re) => [...new Set([...text.matchAll(re)].map((m) => m[0].trim()))];
  say(`## ${name}: exit ${run.status}; ${pick(/\[loaded\].*/g).join("; ") || "NOTHING LOADED"}; ${pick(/^\s+Tests .*$/gm).join("")}`);
  for (const red of pick(/^\s+× .*$/gm)) say(`   ${red.slice(0, 200)}`);
  for (const error of pick(/^(AssertionError|\w*[eE]rror):.*$/gm).slice(0, 4)) say(`   ${error.slice(0, 200)}`);
}
