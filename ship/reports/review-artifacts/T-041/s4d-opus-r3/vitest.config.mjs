// Reviewer's runner, round 3. MUTANT=<name> swaps text while the file is loaded; nothing tracked changes on disk.
// SIM=1 points the loop's three database imports at ./stubs.ts (the loop's own code stays the real one).
import { appendFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const backend = "/projects/yaarian/services/backend/src/";
const folder = import.meta.dirname;
const name = process.env.MUTANT;
const mutant = name ? MUTANTS[name] : undefined;
if (name && !mutant) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-r3",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    let code = source;
    let touched = false;
    if (mutant && file.endsWith(backend + mutant.file)) {
      const found = code.split(mutant.from).length - 1;
      appendFileSync(`${folder}/applied.log`, `${name}: found ${found}\n`);
      if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
      code = code.replace(mutant.from, () => mutant.to);
      touched = true;
    }
    if (process.env.SIM && file.endsWith(`${backend}rooms/occupancy.ts`)) {
      for (const module of ["../calls/routes.js", "../db.js", "../delivery.js"]) {
        if (!code.includes(`"${module}"`)) throw new Error(`import ${module} not found`);
        code = code.replace(`"${module}"`, `"${folder}/stubs.ts"`);
      }
      touched = true;
    }
    return touched ? { code, map: null } : null;
  },
};

export default {
  plugins: [plugin],
  test: {
    include: ["data/s4d-opus-r3/*.test.ts", "projects/yaarian/services/backend/src/*.test.ts"],
    fsModuleCache: false,
    maxWorkers: 1,
  },
};
