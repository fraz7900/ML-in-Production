// Fresh Opus, T-053 K3c1 and T-051 J3c. Probes beside the source; faults are planted while a module loads. No tracked file changes.
const HERE = new URL(".", import.meta.url).pathname;
const ROOT = new URL("../../../", import.meta.url).pathname;
const BACKEND = `${ROOT}projects/yaarian/services/backend`;
const { FAULTS } = await import("./faults.mjs");
const name = process.env.FAULT ?? "none";
if (name !== "none" && !FAULTS[name]) throw new Error(`no fault ${name}`);
const plant = {
  name: "k3c-opus-fault", enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name]?.edits ?? []) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
};
const packages = {
  name: "k3c-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const probes = process.env.PROBES === "1";
export default {
  root: BACKEND, cacheDir: `${HERE}../cache/vitest`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: 2, testTimeout: probes ? 240_000 : 15_000, hookTimeout: 60_000, fsModuleCache: false,
    ...(probes ? { dir: HERE, include: [`${HERE}*.probe.test.ts`] } : {}) },
};
