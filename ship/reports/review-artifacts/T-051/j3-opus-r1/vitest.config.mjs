// Fresh Opus, T-051 J3. Probes beside the source; faults and older files are planted while a module loads. No tracked file changes.
import { execFileSync } from "node:child_process";

const HERE = new URL(".", import.meta.url).pathname;
const ROOT = new URL("../../../", import.meta.url).pathname;
const BACKEND = `${ROOT}projects/yaarian/services/backend`;
const { FAULTS } = await import("./faults.mjs");
const name = process.env.FAULT ?? "none";
const old = Object.fromEntries((process.env.OLD ?? "").split(",").filter(Boolean).map((one) => one.split("@")));
const oldText = Object.fromEntries(Object.entries(old).map(([file, commit]) =>
  [file, execFileSync("git", ["show", `${commit}:projects/yaarian/services/backend/src/${file}`], { cwd: ROOT, encoding: "utf8" })]));
if (name !== "none" && !FAULTS[name]) throw new Error(`no fault ${name}`);
const plant = {
  name: "j3-opus-fault", enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    if (oldText[file] !== undefined) {
      process.stderr.write(`APPLIED old ${file}@${old[file]}\n`);
      return { code: oldText[file], map: null };
    }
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
  name: "j3-packages", enforce: "pre",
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
  test: { maxWorkers: 3, testTimeout: probes ? 240_000 : 15_000, hookTimeout: 60_000, fsModuleCache: false,
    ...(probes ? { dir: HERE, include: [`${HERE}*.probe.test.ts`] } : {}) },
};
