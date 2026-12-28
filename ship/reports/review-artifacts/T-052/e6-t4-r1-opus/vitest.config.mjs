// Opus review of T-052 T4. Runs my probes and the repo's own tests, optionally with ONE planted fault. The fault is put in while
// the file is loaded: no tracked file changes. A fault whose text is not found exactly once stops the run; `FAULT-LOADED` in
// the output proves that the changed text was the one that ran.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const yaarian = resolve(root, "projects/yaarian");
const name = process.env.FAULT;
if (name && !FAULTS[name]) throw new Error(`no fault ${name}`);

const plant = {
  name: "plant-a-fault",
  enforce: "pre",
  transform(code, id) {
    if (!name) return null;
    let out = code;
    for (const [file, from, to] of FAULTS[name]) {
      if (!id.endsWith(`/services/backend/src/staff/${file}`)) continue;
      const parts = out.split(from);
      if (parts.length !== 2) throw new Error(`fault ${name}: found ${parts.length - 1} times in ${file}`);
      out = parts.join(to);
      process.stderr.write(`FAULT-LOADED ${name} ${file}\n`);
    }
    return out === code ? null : { code: out, map: null };
  },
};

export default {
  root,
  // Of its own for every run: a shared one gave later faults the text of an earlier run (seen by the missing FAULT-LOADED).
  cacheDir: resolve(here, "cache", `${name ?? "none"}-${process.pid}`),
  plugins: [plant],
  resolve: { alias: [
    { find: /^vitest$/, replacement: resolve(yaarian, "node_modules/vitest/dist/index.js") },
    { find: /^@yaarian\/shared$/, replacement: resolve(yaarian, "packages/shared/dist/index.js") },
  ] },
  test: {
    fsModuleCache: false, // on by default in Vitest 5: it kept the text of the first fault for all later runs
    include: ["data/t052-t4-o/*.test.ts", "projects/yaarian/services/backend/src/**/*.test.ts"],
    exclude: ["**/zz-*", "**/node_modules/**"],
    maxWorkers: 2,
    testTimeout: 15_000,
    hookTimeout: 40_000,
  },
};
