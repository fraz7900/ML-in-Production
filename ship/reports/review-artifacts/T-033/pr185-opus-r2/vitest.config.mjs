import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const project = fileURLToPath(new URL("../../../projects/yaarian/", import.meta.url));

export default {
  root: fileURLToPath(new URL("../../../", import.meta.url)),
  resolve: {
    alias: [
      { find: /^@backend\/(.*)\.js$/, replacement: `${project}services/backend/src/$1.ts` },
      { find: /^vitest$/, replacement: `${project}node_modules/vitest/dist/index.js` },
    ],
  },
  test: { dir: here, include: ["**/*.test.ts"] },
};
