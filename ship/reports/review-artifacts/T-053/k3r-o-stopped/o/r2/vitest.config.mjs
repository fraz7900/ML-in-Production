// Fresh Opus, round 1 of T-053 K3a3 to K3b3 at 3471d419. Probes, and faults planted while a module loads. No tracked file
// changes. Run from the root of the worktree, with YAARIAN_TEST_DATABASE=yaarian_k3ro_test:
//   projects/yaarian/node_modules/.bin/vitest run --config data/t053-k3-opus-r1/vitest.config.mjs --project probe-<name>
// The way of planting is that of the K3a review.

const HERE = new URL(".", import.meta.url).pathname;
const { FAULTS } = await import(`${HERE}${process.env.FAULT_SET ?? "faults-r2"}.mjs`);
const BACKEND = new URL("../../../../projects/yaarian/services/backend", import.meta.url).pathname;

// FAULT_JOIN=a,b,c plants several faults at once as the project fault-joined; FAULT_FILES limits the test files of every fault.
const joined = (process.env.FAULT_JOIN ?? "").split(",").filter(Boolean);
if (joined.length > 0) {
  FAULTS.joined = { tests: [...new Set(joined.flatMap((name) => FAULTS[name].tests))], edits: joined.flatMap((name) => FAULTS[name].edits) };
}
const only = (process.env.FAULT_FILES ?? "").split(",").filter(Boolean);
const pick = (tests) => only.length > 0 ? tests.filter((test) => only.includes(test)) : tests;
const plant = (name) => ({
  name: `k3-opus-fault-${name}`, enforce: "pre",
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
const packages = {
  name: "k3-opus-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 120_000, hookTimeout: 120_000, fsModuleCache: false };
const PROBES = ["own", "stale", "sentences", "histories", "cuts", "readonly", "calls", "terminal", "load", "old", "anew", "now", "flood", "bio", "opener", "migration", "fg", "more", "drop-db"];

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache`,
  test: {
    maxWorkers: 1,
    projects: [
      ...PROBES.map((name) => ({
        root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: `probe-${name}`, dir: HERE, include: [`${HERE}${name}.probe.test.ts`] },
      })),
      ...Object.entries(FAULTS).map(([name, { tests }]) => ({
        root: BACKEND, plugins: [plant(name)],
        test: { name: `fault-${name}`, include: pick(tests), testTimeout: 60_000, hookTimeout: 60_000, fsModuleCache: false },
      })),
    ],
  },
};
