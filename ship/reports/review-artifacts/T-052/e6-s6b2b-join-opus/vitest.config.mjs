// One grouped run: each fault is a project of its own with the repository's tests that should notice it, plus my probe.
import { fileURLToPath } from "node:url";

import { FAULTS, plant } from "./faults.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const backend = here("../../projects/yaarian/services/backend");

const project = (id) => ({
  root: backend,
  cacheDir: here(`./cache/${id}`),
  plugins: [{
    name: `plant-${id}`,
    enforce: "pre",
    transform(code, path) {
      const file = path.split("?")[0];
      // The tests that start the real program hand the fault on to it.
      if (/\.(test|probe)\.ts$/.test(file) && code.includes('"--import", "tsx",')) {
        const hook = `${new URL("./child-hook.mjs", import.meta.url).href}?fault=${id}`;
        return { code: code.replaceAll('"--import", "tsx",', `"--import", "tsx", "--import", ${JSON.stringify(hook)},`), map: null };
      }
      const planted = plant(id, path, code);
      if (planted === undefined) return undefined;
      process.stderr.write(`FAULT ${id} loaded in ${FAULTS[id].file}\n`);
      return { code: planted, map: null };
    },
  }],
  server: { fs: { strict: false } },
  test: {
    name: id,
    globals: true,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: [...FAULTS[id].tests, here("./join.probe.ts")],
  },
});

export default {
  root: backend,
  cacheDir: here("./cache/root"),
  test: { maxWorkers: 2, projects: Object.keys(FAULTS).map(project) },
};
