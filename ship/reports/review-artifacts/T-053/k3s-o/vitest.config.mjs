// MUTANT=<fault of faults.mjs>[+<fault>...] plants faults while a module loads; MUTANT=at-<commit> loads menu.ts, decisions.ts
// and read.ts of it. Each planted file leaves a mark when it is evaluated.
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
      if (!["menu", "decisions", "read"].some((one) => id === `${root}/src/staff/${one}.ts`)) return;
      return mark(`${name} ${file}`) + execFileSync("git", ["show", `${name.slice(3)}:projects/yaarian/services/backend/src/staff/${file}`], { cwd: root, encoding: "utf8" });
    }
    const mine = name.split("+").filter((one) => id === `${root}/src/staff/${faults[one][0]}.ts`);
    if (!mine.length) return;
    let planted = code;
    for (const one of mine) {
      const [, from, to] = faults[one];
      if (planted.split(from).length !== 2) throw new Error(`fault ${one} fits ${planted.split(from).length - 1} times`);
      planted = planted.replace(from, () => to);
    }
    return mark(mine.join("+")) + planted;
  },
};
export default {
  root, cacheDir: here + "cache", plugins: [plant], resolve: { alias: [{ find: /^@src\//, replacement: root + "/src/" }] },
  server: { fs: { strict: false } },
  test: {
    fsModuleCache: false, fileParallelism: false, maxWorkers: 1, testTimeout: 60000, hookTimeout: 60000,
    ...(process.env.PROBE ? { dir: here, include: process.env.PROBE.split(",").map((one) => `${here}${one}.probe.test.ts`) } : {}),
  },
};
