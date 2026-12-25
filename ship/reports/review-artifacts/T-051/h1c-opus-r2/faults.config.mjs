// One vitest run, one project for each fault; the tracked files stay as they are (form of round 1).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../projects/yaarian/services/backend");
const faults = {
  none1: [], none2: [], none3: [],
  noTimeouts: [["connectionTimeoutMillis: READY_LIMIT_MS,", ""], ["statement_timeout: READY_LIMIT_MS, query_timeout: READY_LIMIT_MS,", ""]],
  onlyServerLimit: [[", query_timeout: READY_LIMIT_MS", ""]],
};
const plugin = (name) => ({
  name: `t051-h1c-${name}`,
  enforce: "pre",
  transform(code, id) {
    if (!faults[name].length || id.split("?")[0] !== join(root, "src/ready.ts")) return undefined;
    let out = code;
    for (const [from, to] of faults[name]) {
      if (!out.includes(from)) throw new Error(`fault ${name}: text not found`);
      out = out.replace(from, () => to);
    }
    return { code: out, map: null };
  },
});
export default {
  root,
  test: {
    maxWorkers: 3,
    projects: Object.keys(faults).map((name) => ({
      root, plugins: [plugin(name)],
      test: { name, include: ["src/ready.test.ts"], testTimeout: 25_000, hookTimeout: 25_000 },
    })),
  },
};
