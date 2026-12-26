// Faults planted while a module loads or a file is read; no tracked file changes. FAULT names one, or "none" for the control.
import { FAULTS } from "./faults.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const name = process.env.FAULT ?? "none";
const plant = {
  name: "j2-opus-fault", enforce: "pre",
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
export default {
  root: BACKEND, cacheDir: `${HERE}../cache/vitest`, plugins: [plant],
  test: { maxWorkers: 3, testTimeout: 15_000, hookTimeout: 40_000, fsModuleCache: false, setupFiles: [`${HERE}read-fault.mjs`] },
};
