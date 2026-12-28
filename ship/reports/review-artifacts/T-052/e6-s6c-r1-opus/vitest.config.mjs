// Fresh Opus (O), T-052 S6c round 1. FAULT=<name of faults.mjs> plants it in memory while the module loads and says so, or
// stops when the text does not fit exactly once. PROBE=<name> runs <name>.probe.test.ts of this folder. No tracked file changes.
import { faults } from "./faults.mjs";
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT ?? "";
if (name && !faults[name]) throw new Error(`no fault ${name}`);
const plant = {
  name: "s6co-fault", enforce: "pre",
  transform(source, id) {
    if (!name) return undefined;
    const mine = faults[name].filter(([file]) => id.split("?")[0] === `${BACKEND}/src/${file}`);
    if (!mine.length) return undefined;
    let code = source;
    for (const [, from, to] of mine) {
      if (code.split(from).length !== 2) throw new Error(`fault ${name} does not fit`);
      code = code.replace(from, () => to);
    }
    process.stderr.write(`[loaded] ${name} in ${mine[0][0]}\n`);
    return { code, map: null };
  },
};
const packages = {
  name: "s6co-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    return undefined;
  },
};
const probe = process.env.PROBE;
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: 1, silent: false, reporters: ["verbose"], testTimeout: probe ? 240_000 : 15_000, hookTimeout: 60_000,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
