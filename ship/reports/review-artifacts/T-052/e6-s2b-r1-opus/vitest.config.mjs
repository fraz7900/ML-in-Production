// Runs my probes from data/ against the untouched source. FAULT names one fault of faults.mjs: it is put into the source in
// memory when the module is loaded, and "[fault loaded]" is printed with the file, or the run stops when the text is not there.
import { resolve } from "node:path";
import { faults } from "./faults.mjs";

const here = import.meta.dirname;
const backend = resolve(here, "../../projects/yaarian/services/backend");
const modules = resolve(backend, "../../node_modules");
const fault = process.env.FAULT ? faults[process.env.FAULT] : undefined;
if (process.env.FAULT && !fault) throw new Error(`no such fault: ${process.env.FAULT}`);

const swap = (text, from, to, what) => {
  if (text.split(from).length !== 2) throw new Error(`fault text not found exactly once in ${what}`);
  return text.replace(from, () => to);
};
const plugin = {
  name: "faults", enforce: "pre",
  transform(code, id) {
    const file = id.split("?")[0];
    if (!fault) return undefined;
    if (fault.sql && file.endsWith("/src/db.ts")) {
      // The migration is read at run time: change its text where it is read.
      const read = 'await db.query(await readFile(new URL(file, directory), "utf8"));';
      return swap(code, read, `{ let text = await readFile(new URL(file, directory), "utf8");
        if (file === ${JSON.stringify(fault.sql)}) {
          const from = ${JSON.stringify(fault.from)};
          if (text.split(from).length !== 2) throw new Error("fault text not found in the migration");
          text = text.replace(from, () => ${JSON.stringify(fault.to)});
          process.stdout.write("[fault loaded] " + file + "\\n");
        }
        await db.query(text); }`, "db.ts");
    }
    if (fault.also && file.endsWith(`/src/${fault.also.file}`)) {
      return `${swap(code, fault.also.from, fault.also.to, fault.also.file)}\nprocess.stdout.write("[fault loaded] ${fault.also.file}\\n");`;
    }
    if (fault.file && file.endsWith(`/src/${fault.file}`)) {
      const changed = swap(code, fault.from, fault.to, fault.file);
      return `${changed}\nprocess.stdout.write("[fault loaded] ${fault.file}\\n");`;
    }
    return undefined;
  },
};

export default {
  root: backend,
  plugins: [plugin],
  resolve: { alias: [
    { find: /^@src\/(.*)$/, replacement: `${backend}/src/$1` },
    { find: /^pg$/, replacement: `${modules}/pg/esm/index.mjs` },
    { find: /^@yaarian\/shared$/, replacement: resolve(backend, "../../packages/shared/dist/index.js") },
  ] },
  server: { fs: { strict: false } },
  test: {
    globals: true, testTimeout: 30_000, hookTimeout: 60_000, fsModuleCache: false,
    include: [`${here}/*.probe.ts`, "src/**/*.test.ts"],
  },
};
