import { fileURLToPath } from "node:url";

export default {
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: { alias: {
    "@src": fileURLToPath(new URL("../../projects/yaarian/services/backend/src", import.meta.url)),
    "@yaarian/shared": fileURLToPath(new URL("../../projects/yaarian/packages/shared/dist/index.js", import.meta.url)),
    vitest: fileURLToPath(new URL("../../projects/yaarian/node_modules/vitest/dist/index.js", import.meta.url)),
  } },
};
