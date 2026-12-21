import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

// Run from projects/yaarian/services/backend. BACKEND resolves to that directory (process.cwd()).
const here = dirname(fileURLToPath(import.meta.url));
export default {
  resolve: { alias: { BACKEND: process.cwd() } },
  server: { fs: { allow: [here, process.cwd(), `${process.cwd()}/../..`] } },
  test: { root: here, include: ["*.test.ts"], testTimeout: 30_000 },
};
