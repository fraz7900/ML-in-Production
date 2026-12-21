import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
export default {
  test: {
    globals: true,
    dir: here,
    include: ["pr139-r4-opus-probe.test.ts"],
    fileParallelism: false,
  },
  server: { fs: { strict: false } },
};
