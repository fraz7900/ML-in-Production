// srv5's runs: the backend's own limits, one worker, no module cache.
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export default {
  root: here("../../"),
  server: { fs: { allow: [here("../../")] } },
  test: {
    include: ["projects/yaarian/services/backend/src/{lock-sites*,pr1[456]*scan*,pr162-opus-2322-s011-gaps,pr162-r2-astra-ids,j5a-together,app,index-shutdown}.test.ts"],
    globals: (process.env.SRV5_SETUP ?? "").includes("compare"),
    testTimeout: Number(process.env.SRV5_TIMEOUT ?? 15_000),
    hookTimeout: 15_000,
    maxWorkers: 1,
    fileParallelism: false,
    fsModuleCache: false,
    setupFiles: (process.env.SRV5_SETUP ?? "").split(",").filter(Boolean).map((name) => here(name)),
  },
};
