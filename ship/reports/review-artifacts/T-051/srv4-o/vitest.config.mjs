// O's runs: the backend's own limits, one worker, no module cache, and a watcher for what a case leaves behind.
import { fileURLToPath } from "node:url";
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export default {
  root: here("../../"),
  test: {
    include: ["projects/yaarian/services/backend/src/{app,index-shutdown,lock-sites}.test.ts", "data/srv4-o/*.test.ts"],
    testTimeout: 15_000, hookTimeout: 15_000, maxWorkers: 1, fileParallelism: false,
    fsModuleCache: false,
    setupFiles: process.env.O_WATCH ? [here("./watch.mjs")] : [],
  },
};
