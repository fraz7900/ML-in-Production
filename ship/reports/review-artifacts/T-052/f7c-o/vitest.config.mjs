// T-052 F7c delta review (O): plants ONE fault, named by FAULT, in memory while the module is loaded. No source file changes,
// so there is nothing to restore; run-faults.mjs checks `git status` after each run all the same.
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const id = process.env.FAULT;
if (id && !FAULTS[id]) throw new Error(`unknown fault ${id}`);

const plant = {
  name: "plant",
  enforce: "pre",
  transform(code, path) {
    if (!id) return undefined;
    const edits = FAULTS[id].edits.filter((edit) => path.split("?")[0].endsWith(`/src/${edit.file}`));
    if (!edits.length) return undefined;
    let changed = code;
    for (const { file, from, to } of edits) {
      const parts = changed.split(from);
      if (parts.length !== 2) throw new Error(`fault ${id}: ${parts.length - 1} places in ${file}`);
      changed = parts.join(to);
    }
    // Written by the changed module when it RUNS, not when it is changed.
    const mark = `\nimport { appendFileSync as f7coMark } from "node:fs";\nf7coMark(${JSON.stringify(here("./marks.txt"))}, "${id} ran in ${edits[0].file}\\n");\n`;
    return { code: changed + mark, map: null };
  },
};

export default {
  root: here("../../projects/yaarian/services/backend"),
  cacheDir: here("./cache"),
  plugins: [plant],
  server: { fs: { strict: false } },
  resolve: { alias: { vitest: here("../../projects/yaarian/node_modules/vitest/dist/index.js") } },
  test: {
    fsModuleCache: false,
    maxWorkers: 1,
    fileParallelism: false,
    testTimeout: id ? 45_000 : 15_000,
    hookTimeout: 15_000,
    reporters: ["verbose"],
    include: ["src/**/*.test.ts", here("./*.probe.ts")],
  },
};
