// Reviewer's runner, S5c3b. OLD=1 loads the loop of 8c4819a1; MUTANT=<name> swaps text while a file is loaded; SIM=1 points
// the loop's database imports at ./stubs.ts. Nothing tracked changes on disk.
import { appendFileSync, readFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const backend = "/projects/yaarian/services/backend/src/";
const folder = import.meta.dirname;
const name = process.env.MUTANT;
const mutant = name ? MUTANTS[name] : undefined;
if (name && !mutant) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-s5c3b",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    const isLoop = file.endsWith(`${backend}rooms/occupancy.ts`);
    let code = isLoop && process.env.OLD ? readFileSync(`${folder}/old-occupancy.txt`, "utf8") : source;
    if (mutant && file.endsWith(backend + mutant.file)) {
      const found = code.split(mutant.from).length - 1;
      appendFileSync(`${folder}/applied.log`, `${name}: found ${found}\n`);
      if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
      code = code.replace(mutant.from, () => mutant.to);
    }
    if (process.env.SIM && isLoop) {
      for (const module of ["../calls/routes.js", "../db.js", "../delivery.js"]) {
        if (!code.includes(`"${module}"`)) throw new Error(`import ${module} not found`);
        code = code.replace(`"${module}"`, `"${folder}/stubs.ts"`);
      }
    }
    return code === source ? null : { code, map: null };
  },
};

export default {
  plugins: [plugin],
  test: {
    include: ["data/t041-s5c3b-opus-r1/*.test.ts", "projects/yaarian/services/backend/src/*.test.ts"],
    fsModuleCache: false,
    maxWorkers: 2,
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
};
