// Runs the probe, or named test files with one planted fault (JO_FAULT). A fault lives in the transform only: no tracked file changes.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const worktree = fileURLToPath(new URL("../../", import.meta.url));
const backend = `${worktree}projects/yaarian/services/backend`;

const swap = (from, to) => (code) => {
  if (code.split(from).length !== 2) throw new Error(`fault does not fit exactly once: ${from}`);
  return code.replace(from, () => to);
};
const faults = {
  // The other side of the conflict: main's map.ts, without S2a's rows.
  "map-main": { file: "/src/safety/erase/map.ts", edit: () => readFileSync(`${here}map.main.ts`, "utf8") },
  // T1's rule carried into the report route: an ended friendship is refused at once.
  "report-open-only": { file: "/src/safety/routes.ts",
    edit: swap("AND (f.id IS NULL OR ${callEnded} IS NULL OR ${callEnded} >= ${eraseLineSql})", "AND (f.id IS NULL OR ${callEnded} IS NULL)") },
};
const name = process.env.JO_FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`unknown fault ${name}`);

export default {
  root: worktree,
  plugins: fault ? [{ name: "planted-fault", enforce: "pre", transform(code, id) {
    if (!id.split("?")[0].endsWith(fault.file)) return null;
    const changed = fault.edit(code);
    if (changed === code) throw new Error("fault changed nothing");
    console.error(`FAULT LOADED ${name} in ${id}`);
    return { code: changed, map: null };
  } }] : [],
  test: {
    globals: true, testTimeout: 15_000, hookTimeout: 15_000, maxWorkers: 1,
    include: process.env.JO_FILES ? process.env.JO_FILES.split(",").map((file) => `${backend}/${file}`) : [`${here}join.probe.test.ts`],
    exclude: ["**/node_modules/**"],
  },
};
