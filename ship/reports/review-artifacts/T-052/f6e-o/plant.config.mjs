// My own planted faults, put in while loading (no file changes). PLANT=<id>; each load of the changed file writes a line to marks.log.
import { fileURLToPath } from "node:url";
import { faults } from "./faults.mjs";
const here = (s) => fileURLToPath(new URL(s, import.meta.url));
const id = process.env.PLANT;
export default {
  root: here("./clean/projects/yaarian/services/backend"), cacheDir: here("./cache/" + (id || "none")),
  test: { fsModuleCache: false, maxWorkers: 3, testTimeout: 30_000, hookTimeout: 30_000, bail: id ? 2 : 0 },
  plugins: [{
    name: "plant", enforce: "pre",
    transform(code, path) {
      if (!id) return;
      const [file, from, to] = faults[id];
      if (!path.endsWith("/src/" + file + ".ts")) return;
      if (code.split(from).length !== 2) throw Error("bad replacement " + id);
      const mark = `import {appendFileSync as markLoaded} from "node:fs";markLoaded(${JSON.stringify(here("./marks.log"))},${JSON.stringify(id + " " + file + "\n")});\n`;
      return { code: mark + code.replace(from, () => to), map: null };
    },
  }],
};
