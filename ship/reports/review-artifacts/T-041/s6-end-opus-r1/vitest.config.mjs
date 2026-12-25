// One vitest run with one project for each planted fault, and one for the probes, which run on the unchanged code.
import { FAULTS } from "./faults.mjs";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const HERE = new URL(".", import.meta.url).pathname;

const plant = (name) => ({
  name: "planted-fault", enforce: "pre",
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
  name: "packages-of-the-backend", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const limits = { testTimeout: 60_000, hookTimeout: 90_000 };

export default {
  root: BACKEND,
  test: {
    projects: [
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
        server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: "probe", dir: HERE, include: [`${HERE}*.probe.test.ts`] } },
      ...Object.entries(FAULTS).map(([name, { tests }]) =>
        ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name, include: tests } })),
    ],
  },
};
