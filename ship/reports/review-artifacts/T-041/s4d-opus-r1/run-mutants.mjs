// node data/s4d-opus-r1/run-mutants.mjs <from> <to>: runs the slice's own tests against each mutant, one after another.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const src = "projects/yaarian/services/backend/src/";
const names = Object.keys(MUTANTS).filter((name) => !name.startsWith("fix_")).slice(Number(process.argv[2]), Number(process.argv[3]));
for (const name of names) {
  const start = MUTANTS[name].file === "app.ts" || MUTANTS[name].file === "config.ts";
  const run = spawnSync("projects/yaarian/node_modules/.bin/vitest",
    ["run", "--config", "data/s4d-opus-r1/vitest.config.mjs", `${src}${start ? "occupancy-start.test.ts" : "occupancy.test.ts"}`],
    { env: { ...process.env, MUTANT: name, NO_COLOR: "1" }, encoding: "utf8", timeout: 90_000 });
  const out = `${run.stdout}${run.stderr}`;
  const failed = [...out.matchAll(/^ FAIL {2}\S+ > (.*)$/gm)].map((match) => match[1]);
  const applied = readFileSync("data/s4d-opus-r1/applied.log", "utf8").split("\n").includes(`${name}: found 1`);
  const line = `${name}: ${!applied ? "NOT APPLIED" : run.status === 0 ? "SURVIVED" : `red (${failed.length})`}${failed.slice(0, 3).join(" | ") || out.trim().split("\n").at(-1)}\n`;
  process.stdout.write(line);
  appendFileSync("data/s4d-opus-r1/mutants.log", line);
}
