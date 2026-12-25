// Fresh Opus, round 1 of T-053 K2 and K2b at 7c7fb6df. Probes, and faults planted while a module loads. No tracked file
// changes. Run from the root of the worktree:
//   projects/yaarian/node_modules/.bin/vitest run --config data/t053-k2-opus-r1/vitest.config.mjs --project probe-<name>
import { FAULTS } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const DATABASE = "k2opus_r1_test";

const plant = (name) => ({
  name: `k2-opus-fault-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name].edits) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});
const ownDatabase = {
  name: "k2-opus-own-database", enforce: "pre",
  transform(code, id) {
    if (id.split("?")[0] !== `${BACKEND}/src/test-db.ts`) return undefined;
    const from = `TEST_DATABASE = "yaarian_t009_test"`;
    if (code.split(from).length !== 2) throw new Error("own database does not fit");
    return { code: code.replace(from, `TEST_DATABASE = "${DATABASE}"`), map: null };
  },
};
const packages = {
  name: "k2-opus-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false };
const PROBES = ["looks", "calls", "warm", "commit", "crash", "living", "channel", "locks", "rest", "drop-db"];

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    maxWorkers: 3,
    projects: [
      ...PROBES.map((name) => ({
        root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages, ownDatabase],
        test: { ...limits, name: `probe-${name}`, dir: HERE, include: [`${HERE}${name}.probe.test.ts`] },
      })),
      ...Object.entries(FAULTS).map(([name, { tests }]) => ({
        root: BACKEND, plugins: [plant(name), ownDatabase],
        test: { name: `fault-${name}`, include: tests, testTimeout: 15_000, hookTimeout: 40_000, fsModuleCache: false },
      })),
    ],
  },
};
