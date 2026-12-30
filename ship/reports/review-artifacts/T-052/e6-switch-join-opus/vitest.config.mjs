// My own probe only. The root is the backend, so that its packages are found; globals, because the probe lies outside it.
import { fileURLToPath } from "node:url";

export default {
  root: fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url)),
  server: { fs: { strict: false } },
  test: {
    globals: true,
    dir: fileURLToPath(new URL(".", import.meta.url)),
    include: ["**/joined.probe.test.ts"],
    testTimeout: 90_000,
    hookTimeout: 60_000,
    maxWorkers: 1,
  },
};
