// Fresh Opus (O), T-052 S2a round 1. Faults are planted in memory while a module loads; no tracked file changes.
// FAULT names one fault of faults.mjs, BASE=<commit> + BASE_FILES=a,b loads those product files of that commit, PROBE one probe here.
import { execFileSync } from "node:child_process";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const { FAULTS } = await import("./faults.mjs");
const name = process.env.FAULT ?? "none";
if (name !== "none" && !FAULTS[name]) throw new Error(`no fault ${name}`);
const base = process.env.BASE;
const ofBase = (process.env.BASE_FILES ?? "").split(",").filter(Boolean);

const plant = {
  name: "s2ar1o-fault", enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    if (base && ofBase.includes(file)) {
      changed = execFileSync("git", ["show", `${base}:projects/yaarian/services/backend/src/${file}`], { cwd: BACKEND, encoding: "utf8" });
    }
    for (const [target, from, to] of FAULTS[name]?.edits ?? []) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${base ?? ""} ${name} ${file}\n`);
    return { code: changed, map: null };
  },
};
const packages = {
  name: "s2ar1o-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) {
      return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    }
    return undefined;
  },
};
const probe = process.env.PROBE;
export default {
  root: BACKEND, cacheDir: `${HERE}cache`, plugins: [plant, packages],
  resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] },
  server: { fs: { strict: false } },
  test: { maxWorkers: probe ? 1 : 2, testTimeout: probe ? 240_000 : 15_000, hookTimeout: probe ? 60_000 : 15_000, fsModuleCache: false,
    ...(probe ? { dir: HERE, include: [`${HERE}${probe}.probe.test.ts`] } : {}) },
};
