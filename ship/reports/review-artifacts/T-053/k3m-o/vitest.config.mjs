// Own probes. A fault (env FAULT) is planted in memory while the module loads and leaves a mark in marks.txt; no tracked file
// changes. env BASE=<commit>: the product files of src/staff are read from that commit with `git show`.
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const root = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const { FAULT: name = "", BASE: base = "", PROBE: probe = "", CHILD: child = "" } = process.env;
// A fault in the command that a terminal test starts: bin/node plants it there (child-fault.mjs), nothing is planted here.
if (child) writeFileSync(`${here}child-fault.txt`, child);
const faults = existsSync(`${here}faults.mjs`) ? (await import("./faults.mjs")).default : {};
for (const one of name ? name.split(",") : []) if (!faults[one]) throw new Error(`no fault ${one}`);
const plant = {
  name: "k3mo", enforce: "pre",
  resolveId(source, importer) {
    return importer?.startsWith(here) && !/^(\.|\/|@src\/|node:)/.test(source)
      ? this.resolve(source, `${root}/src/app.ts`, { skipSelf: true }) : undefined;
  },
  transform(code, id) {
    const file = id.split("?")[0];
    if (base && file.startsWith(`${root}/src/staff/`) && !file.endsWith(".test.ts") && !file.includes("fixtures")) {
      const old = execFileSync("git", ["show", `${base}:projects/yaarian/services/backend/src/staff/${file.split("/").at(-1)}`],
        { cwd: root, encoding: "utf8" });
      return `console.error("LOADED ${base.slice(0, 8)} ${file.split("/").at(-1)}");\n${old}`;
    }
    if (!name) return undefined;
    let [changed, marks] = [code, ""];
    for (const one of name.split(",")) {
      const [at, from, to, nth = 0] = faults[one];
      if (file !== `${root}/src/${at}`) continue;
      const parts = changed.split(from);
      if (parts.length < nth + 2) throw new Error(`fault ${one} does not fit`);
      changed = `${parts.slice(0, nth + 1).join(from)}${to}${parts.slice(nth + 1).join(from)}`;
      marks += `k3moMark(${JSON.stringify(`${here}marks.txt`)}, "LOADED ${one}\\n"); console.error("LOADED ${one}"); `;
    }
    return marks ? `import { appendFileSync as k3moMark } from "node:fs"; ${marks}\n${changed}` : undefined;
  },
};
export default {
  root, cacheDir: `${here}cache`, plugins: [plant],
  resolve: { alias: [{ find: /^@src\//, replacement: `${root}/src/` }] }, server: { fs: { strict: false } },
  test: { fsModuleCache: false, fileParallelism: false, maxWorkers: 1, testTimeout: 60_000, hookTimeout: 60_000,
    ...(child ? { env: { PATH: `${here}bin:${process.env.PATH}` } } : {}),
    ...(probe ? { dir: here, include: probe.split(",").map((one) => `${here}${one}.probe.test.ts`) } : {}) },
};
