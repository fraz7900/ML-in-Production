// Reviewer's runner. MUTANT=<name> swaps text in a source file while it is loaded; nothing on disk changes.
// It prints "applied <name>" when the swap really happened, so a swap that never loaded cannot pass for a result.
import { appendFileSync } from "node:fs";

import { MUTANTS } from "./mutants.mjs";

const backend = "/projects/yaarian/services/backend/src/";
const name = process.env.MUTANT;
const mutant = name ? MUTANTS[name] : undefined;
if (name && !mutant) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-mutant",
  enforce: "pre",
  transform(code, id) {
    if (!mutant || !id.split("?")[0].endsWith(backend + mutant.file)) return null;
    const found = code.split(mutant.from).length - 1;
    appendFileSync("data/s4d-opus-r1/applied.log", `${name}: found ${found}\n`);
    if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
    return { code: code.replace(mutant.from, () => mutant.to), map: null };
  },
};

export default {
  plugins: [plugin],
  test: {
    include: ["data/s4d-opus-r1/*.test.ts", "projects/yaarian/services/backend/src/*.test.ts"],
    fsModuleCache: false, // the cache key does not know MUTANT
    maxWorkers: 2,
  },
};
