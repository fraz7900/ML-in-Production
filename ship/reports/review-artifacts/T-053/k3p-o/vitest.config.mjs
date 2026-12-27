// MUTANT=<fault of faults.mjs> plants one fault while a module loads; MUTANT=at-<commit> loads menu.ts and decisions.ts of it.
import { execFileSync } from "node:child_process";

import faults from "./faults.mjs";

const here = new URL(".", import.meta.url).pathname;
const root = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.MUTANT;
const mark = (what) => `import {appendFileSync as markLoaded} from "node:fs"; markLoaded(${JSON.stringify(here + "marks.txt")},${JSON.stringify(`LOADED ${what}\n`)});console.error(${JSON.stringify(`LOADED ${what}`)});\n`;
const plant = {
  name: "review", enforce: "pre",
  resolveId(source, from) {
    if (from?.startsWith(here) && !source.match(/^(\.|\/|@src\/|node:)/)) return this.resolve(source, root + "/src/app.ts", { skipSelf: true });
  },
  transform(code, id) {
    if (!name) return;
    if (name.startsWith("at-")) {
      const file = id.split("/").at(-1);
      if (![root + "/src/staff/menu.ts", root + "/src/staff/decisions.ts"].includes(id)) return;
      return mark(`${name} ${file}`) + execFileSync("git", ["show", `${name.slice(3)}:projects/yaarian/services/backend/src/staff/${file}`], { cwd: root, encoding: "utf8" });
    }
    const [file, from, to] = faults[name];
    if (id !== `${root}/src/staff/${file}.ts`) return;
    if (code.split(from).length !== 2) throw new Error(`fault ${name} fits ${code.split(from).length - 1} times`);
    return mark(name) + code.replace(from, () => to);
  },
};
export default {
  root, cacheDir: here + "cache", plugins: [plant], resolve: { alias: [{ find: /^@src\//, replacement: root + "/src/" }] },
  server: { fs: { strict: false } },
  test: {
    fsModuleCache: false, maxConcurrency: 4, fileParallelism: false, maxWorkers: 1, testTimeout: 180000, hookTimeout: 60000,
    ...(process.env.PROBE ? { dir: here, include: process.env.PROBE.split(",").map((one) => `${here}${one}.probe.test.ts`) } : {}),
  },
};
