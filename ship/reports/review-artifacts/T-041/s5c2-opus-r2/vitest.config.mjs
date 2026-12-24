// REVIEW: runs scratch or repository tests against the unchanged source. MUTANT names one breakage, applied in memory.
import { appendFileSync } from "node:fs";
import { MUTANTS } from "./mutants.mjs";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design";
const here = `${root}/data/t041-s5c2-opus-r2`;
const name = process.env.MUTANT;
const chosen = name ? MUTANTS[name] : undefined;
if (name && !chosen) throw new Error(`unknown mutant ${name}`);

const plugin = {
  name: "review-mutant",
  enforce: "pre",
  transform(code, id) {
    const edits = (chosen ?? []).filter(([file]) => id.split("?")[0].endsWith(file));
    if (!edits.length) return undefined;
    let out = code;
    for (const [, from, to] of edits) {
      const found = out.split(from).length - 1;
      appendFileSync(`${here}/applied.log`, `${name} ${found} ${id}\n`);
      if (found !== 1) throw new Error(`mutant ${name}: text found ${found} times`);
      out = out.replace(from, () => to);
    }
    return { code: out, map: null };
  },
};

export default {
  root,
  cacheDir: `${here}/.vite/${name || "none"}`,
  plugins: [plugin],
  test: {
    fsModuleCache: false,
    globals: true,
    include: ["data/t041-s5c2-opus-r2/*.test.ts", "projects/yaarian/services/backend/src/**/*.test.ts"],
    maxWorkers: 1,
    testTimeout: 90_000,
    hookTimeout: 30_000,
  },
};
