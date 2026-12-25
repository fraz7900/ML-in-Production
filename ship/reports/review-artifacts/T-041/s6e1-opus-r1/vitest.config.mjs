// Opus review of T-041 S6e1. Plants one fault (FAULT) while a module is loaded; no source file changes.
// PROBE=1 runs the probe files of this folder instead of the backend's tests.
import { FAULTS } from "./faults.mjs";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend";
const HERE = new URL(".", import.meta.url).pathname;
const fault = process.env.FAULT;
if (fault && !FAULTS[fault]) throw new Error(`unknown fault ${fault}`);

export default {
  root: BACKEND,
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  plugins: [{
    name: "planted-fault", enforce: "pre",
    resolveId(source, importer) {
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
  test: { testTimeout: 60_000, hookTimeout: 60_000,
    ...(process.env.PROBE ? { include: [`${HERE}*.probe.test.ts`], dir: HERE } : {}) },
};
