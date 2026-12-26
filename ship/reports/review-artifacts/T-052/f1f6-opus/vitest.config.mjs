// T-052 F1-F6 review (opus): the backend's tests and my probes, one worker, caches in this folder, and planted faults.
// FAULT=<id> changes one source file in memory while it is loaded and says so; no tracked file is touched.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const backend = here("../../projects/yaarian/services/backend");
const id = process.env.FAULT;
if (id && !FAULTS[id]) throw new Error(`unknown fault ${id}`);

const plant = {
  name: "plant",
  enforce: "pre",
  transform(code, path) {
    if (!id) return undefined;
    const { file, from, to } = FAULTS[id];
    if (!path.split("?")[0].endsWith(`/src/${file}`)) return undefined;
    const parts = code.split(from);
    if (parts.length !== 2) throw new Error(`fault ${id}: ${parts.length - 1} places`);
    appendFileSync(here("./faults-loaded.txt"), `${id} loaded in ${file}\n`);
    return { code: parts.join(to), map: null };
  },
};

export default {
  root: backend,
  // One cache for each fault: vitest keeps transformed files between runs, so a shared one hides a fault or keeps it.
  cacheDir: here(`./cache/${id ?? "none"}`),
  plugins: [plant],
  server: { fs: { strict: false } },
  test: {
    // Off: vitest's module cache lies outside this folder and does not know which fault is planted.
    fsModuleCache: false,
    fsModuleCachePath: here(`./cache/${id ?? "none"}/modules`),
    globals: true,
    maxWorkers: 1,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ["default"],
    include: ["src/**/*.test.ts", here("./*.probe.ts")],
  },
};
