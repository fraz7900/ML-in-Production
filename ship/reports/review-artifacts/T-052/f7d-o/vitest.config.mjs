// Runs only my probe in data/f7d-o against the real backend source.
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export default {
  root: here("../../projects/yaarian/services/backend"),
  cacheDir: here("./cache"),
  server: { fs: { strict: false } },
  resolve: { alias: { vitest: here("../../projects/yaarian/node_modules/vitest/dist/index.js") } },
  test: { fsModuleCache: false, maxWorkers: 1, fileParallelism: false, testTimeout: 15_000, hookTimeout: 15_000,
    reporters: ["verbose"], include: [here("./*.probe.ts")] },
};
