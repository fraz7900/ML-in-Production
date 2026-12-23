// REVIEW: runs scratch tests against the unchanged source. MUTANT names one breakage, applied in memory while a file loads.
import { appendFileSync } from "node:fs";
import { MUTANTS } from "./mutants.mjs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const here = `${root}/data/t041-s5c3a-opus-r1`;
const name = process.env.MUTANT;
const chosen = name ? MUTANTS[name] : undefined;
if (name && !chosen) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-mutant",
  enforce: "pre",
  transform(code, id) {
    if (!chosen || !id.split("?")[0].endsWith(chosen.file)) return undefined;
    const found = code.split(chosen.from).length - 1;
    appendFileSync(`${here}/applied.log`, `${name} ${found} ${id}\n`);
    if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
    return { code: code.replace(chosen.from, () => chosen.to), map: null };
  },
};

export default {
  root,
  cacheDir: `${here}/.vite/${name || "none"}`,
  plugins: [plugin],
  test: {
    fsModuleCache: false,
    globals: true,
    include: ["data/t041-s5c3a-opus-r1/*.test.ts", "projects/yaarian/services/backend/src/**/*.test.ts"],
    maxWorkers: 2,
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
};
