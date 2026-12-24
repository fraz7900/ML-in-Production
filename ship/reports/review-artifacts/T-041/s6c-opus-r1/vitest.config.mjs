// Opus review of T-041 S6c0/S6c1a/S6c1b. Plants one fault (FAULT) while a module is loaded; no source file changes.
// PROBE=1 also takes the probe files of this folder, which import the backend's sources by absolute path.
const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const HERE = new URL(".", import.meta.url).pathname;
const { FAULTS } = process.env.FAULTS ? await import(process.env.FAULTS) : { FAULTS: {} };
const fault = process.env.FAULT;
if (fault && !FAULTS[fault]) throw new Error(`unknown fault ${fault}`);

export default {
  root: BACKEND,
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  plugins: [{
    name: "planted-fault", enforce: "pre",
    resolveId(source, importer) {
      // A probe lies outside the project: its packages are those of the backend.
      if (importer?.startsWith(HERE) && !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("@src/")
        && !source.startsWith("node:")) return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
      return undefined;
    },
    transform(code, id) {
      if (!fault || !id.startsWith(`${BACKEND}/src/`)) return undefined;
      const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
      let changed = code;
      for (const [target, from, to] of FAULTS[fault].edits) {
        if (target !== file) continue;
        if (changed.split(from).length !== 2) throw new Error(`fault ${fault} does not fit ${file}`);
        changed = changed.replace(from, () => to);
      }
      if (changed === code) return undefined;
      process.stderr.write(`APPLIED ${fault} ${file}\n`);
      return { code: changed, map: null };
    },
  }],
  test: { testTimeout: 60_000, hookTimeout: 30_000,
    ...(process.env.PROBE ? { include: [`${HERE}*.probe.test.ts`], root: BACKEND, dir: HERE } : {}) },
};
