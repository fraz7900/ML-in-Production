// Own probes and own faults; a fault is planted while the module loads and leaves a mark. No tracked file changes.
import { appendFileSync } from "node:fs";
const HERE = new URL(".", import.meta.url).pathname;
const SCRATCH = new URL("../", import.meta.url).pathname;
const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const { FAULTS } = await import("./faults.mjs");
const name = process.env.FAULT ?? "";
if (name && !FAULTS[name]) throw new Error(`no fault ${name}`);
const plant = {
  name: "k3ro", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(SCRATCH) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
  transform(code, id) {
    if (!name) return undefined;
    const { file, from, to } = FAULTS[name];
    if (id.split("?")[0] !== `${BACKEND}/src/staff/${file}`) return undefined;
    if (code.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
    const mark = `import { appendFileSync as k3roMark } from "node:fs"; k3roMark(${JSON.stringify(`${SCRATCH}loaded.txt`)}, "${name}\\n");\n`;
    return { code: mark + code.replace(from, () => to), map: null };
  },
};
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: 1, fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false,
    ...(name && !process.env.OWN ? {} : { dir: HERE, include: [`${HERE}*.probe.test.ts`] }) },
};
void appendFileSync;
