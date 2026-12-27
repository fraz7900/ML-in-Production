// srv4b's runs: the backend's own limits, one worker, no module cache.
import { fileURLToPath } from "node:url";

export default {
  root: fileURLToPath(new URL("../../", import.meta.url)),
  test: {
    include: ["projects/yaarian/services/backend/src/{index-shutdown,j5a-together,lock-sites}.test.ts",
      "projects/yaarian/services/backend/src/staff/*.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
    maxWorkers: 1,
    fileParallelism: false,
    fsModuleCache: false,
  },
};
