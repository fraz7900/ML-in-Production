// Runs the author's tests against each mutant, one after another. node run-mutants.mjs <from> <to>
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const folder = import.meta.dirname;
const tests = "projects/yaarian/services/backend/src/";
const names = Object.keys(MUTANTS).filter((name) => !name.startsWith("trial")).slice(Number(process.argv[2]), Number(process.argv[3]));
for (const name of names) {
  const config = ["app.ts", "config.ts"].includes(MUTANTS[name].file);
  const run = spawnSync("projects/yaarian/node_modules/.bin/vitest", ["run", "--config", `${folder}/vitest.config.mjs`,
    `${tests}${config ? "occupancy-start" : "occupancy"}.test.ts`], { env: { ...process.env, MUTANT: name }, encoding: "utf8", timeout: 100_000 });
  const failed = [...run.stdout.matchAll(/^ FAIL .*? > (.*)$/gm)].map((match) => match[1]);
  const line = `${name}: ${run.status === 0 ? "SURVIVED" : run.status === null ? "TIMED OUT" : "red"} ${[...new Set(failed)].slice(0, 3).join(" | ")}`;
  console.log(line);
  appendFileSync(`${folder}/mutants.log`, `${line}\n`);
}
