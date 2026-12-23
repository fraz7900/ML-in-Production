// REVIEW: runs scratch tests against the unchanged source. MUTANT names one breakage, applied in memory while a file loads.
import { appendFileSync, readFileSync } from "node:fs";
import { MUTANTS } from "./mutants.mjs";

const name = process.env.MUTANT;
const chosen = name ? MUTANTS[name] : undefined;
if (name && !chosen) throw new Error(`unknown mutant ${name}`);
const LOG = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t041-s5a-opus-r1/applied.log";

const plugin = {
  name: "review-mutant",
  enforce: "pre",
  transform(code, id) {
    if (process.env.OLD === "1") {
      const old = id.endsWith("/src/calls/routes.ts") ? "old-calls-routes.txt" : id.endsWith("/src/safety/routes.ts") ? "old-safety-routes.txt" : undefined;
      return old && { code: readFileSync(LOG.replace("applied.log", old), "utf8"), map: null };
    }
    if (!chosen || !id.split("?")[0].endsWith(chosen.file)) return undefined;
    const found = code.split(chosen.from).length - 1;
    appendFileSync(LOG, `${name} ${found} ${id}\n`);
    if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
    return { code: code.replace(chosen.from, () => chosen.to), map: null };
  },
};

export default {
  root: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra",
  // One cache for each mutant: a module kept from another run would hide the change.
  cacheDir: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t041-s5a-opus-r1/.vite/${name || "none"}`,
  plugins: [plugin],
  test: {
    // The shared cache once served a mutated file to a later run (seen in own-race, end_kind lost).
    fsModuleCache: false,
    globals: true,
    include: ["data/t041-s5a-opus-r1/*.test.ts", "projects/yaarian/services/backend/src/**/*.test.ts"],
    maxWorkers: 2,
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
};
