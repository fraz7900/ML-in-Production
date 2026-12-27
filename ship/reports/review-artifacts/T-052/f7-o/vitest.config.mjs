// T-052 F7 review (O): the backend's tests and my probes, one worker, module cache off. FAULT=<id> changes one source file
// IN MEMORY while it is loaded and says so in marks.txt; no tracked file is ever written.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const id = process.env.FAULT;
if (id && !FAULTS[id]) throw new Error(`unknown fault ${id}`);

const plant = {
  name: "plant",
  enforce: "pre",
  transform(code, path) {
    if (!id || !path.split("?")[0].endsWith(`/src/${FAULTS[id].file}`)) return undefined;
    const { file, from, to } = FAULTS[id];
    const parts = code.split(from);
    if (parts.length !== 2) throw new Error(`fault ${id}: ${parts.length - 1} places`);
    // The mark is written by the changed module when it RUNS, not when it is changed.
    const mark = `\nimport { appendFileSync as f7oMark } from "node:fs";\nf7oMark(${JSON.stringify(here("./marks.txt"))}, "${id} ran in ${file}\\n");\n`;
    return { code: parts.join(to) + mark, map: null };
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
    // Several fault runs stand side by side, so a slow test must not look like a caught fault.
    testTimeout: id ? 45_000 : 15_000,
    hookTimeout: 15_000,
    reporters: ["default"],
    include: ["src/**/*.test.ts", here("./*.probe.ts")],
  },
};
