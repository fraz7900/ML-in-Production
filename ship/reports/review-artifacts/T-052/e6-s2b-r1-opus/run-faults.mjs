// Runs each fault alone, in memory only, against the slice's own suites. Prints: loaded, red tests, first AssertionError, counts.
// node run-faults.mjs <outfile> <fault> [fault...]   (from services/backend)
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [out, ...names] = process.argv.slice(2);
const files = (process.env.FILES ?? "src/safety/erase/profile-step.test.ts src/safety/erase/map.test.ts").split(" ");
const say = (line) => { console.log(line); appendFileSync(join(here, out), `${line}\n`); };
for (const name of names) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers=2", "--config",
    join(here, "vitest.config.mjs"), ...files], { encoding: "utf8",
    env: { ...process.env, FAULT: name === "none" ? "" : name, YAARIAN_TEST_DATABASE: "yaarian_t052s2bo_test" } });
  const text = (run.stdout + run.stderr).replace(/\u001b\[[0-9;]*m/g, "");
  const pick = (re) => [...text.matchAll(re)].map((m) => m[0].trim());
  say(`## ${name}: exit ${run.status}; ${[...new Set(pick(/\[fault loaded\].*/g))].join("; ") || "NOTHING LOADED"}`);
  say(`   ${pick(/^\s+Tests .*$/gm).join("")} | asserts: ${pick(/^AssertionError:.*$/gm).length}, other errors: ${pick(/^(error|TypeError|Error|SyntaxError|ReferenceError):.*$/gm).slice(0, 2).join(" / ") || "none"}`);
  for (const red of pick(/^\s+× .*$/gm)) say(`   ${red}`);
  const first = pick(/^AssertionError:.*$/gm)[0];
  if (first) say(`   ${first.slice(0, 200)}`);
}
