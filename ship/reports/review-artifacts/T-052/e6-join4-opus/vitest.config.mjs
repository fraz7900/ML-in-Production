// Faults are planted in memory while a module loads; no tracked file changes.
import { faults } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT, probe = process.env.PROBE;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`no fault ${name}`);
const plant = {
  name: "j4o-fault", enforce: "pre",
  transform(source, id) {
    if (!fault || id.split("?")[0] !== `${BACKEND}/src/${fault.file}`) return undefined;
    if (source.split(fault.from).length !== 2) throw new Error(`fault ${name} does not fit`);
    return { code: `${source.replace(fault.from, () => fault.to)}\nprocess.stderr.write("APPLIED ${name}\\n");`, map: null };
  },
};
const packages = {
  name: "j4o-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
export default {
  root: BACKEND, cacheDir: `${HERE}cache-${name ?? probe ?? "none"}`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { testTimeout: probe ? 60_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
