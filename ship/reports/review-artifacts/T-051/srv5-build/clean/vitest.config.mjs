// The one file, with the backend's limits, no module cache, and the ratio printed.
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export default {
  root: here("../../../"),
  server: { fs: { allow: [here("../../../")] } },
  test: {
    include: ["projects/yaarian/services/backend/src/staff/clean-text.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    maxWorkers: 1,
    fsModuleCache: false,
    setupFiles: [here("./ratio.mjs")],
  },
};
