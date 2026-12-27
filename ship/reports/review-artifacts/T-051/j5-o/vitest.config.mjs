import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const yaarian = resolve(root, "projects/yaarian");
export default {
  root,
  resolve: {
    alias: {
      vitest: resolve(yaarian, "node_modules/vitest"),
      pg: resolve(yaarian, "node_modules/pg"),
      "@yaarian/shared": resolve(yaarian, "packages/shared/dist/index.js"),
    },
  },
  test: {
    include: ["data/j5-o/*.probe.test.ts", "data/j5-o/drop-db.test.ts","projects/yaarian/services/backend/src/**/*.test.ts"],
    maxWorkers: 1, fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000,
    // The fault, if one is asked for, is put into the source as it is loaded; no file is changed.
    experimental: { fsModuleCache: false },
  },
  plugins: process.env.J5O_FAULT ? [(await import("./faults.mjs")).plugin(process.env.J5O_FAULT)] : [],
};
