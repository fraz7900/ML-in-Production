// Scratch config of the reviewer. FAULT=<name> changes one source file in memory only; no tracked file is touched.
import { readFileSync } from "node:fs";

const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend";
const scratch = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s6a1a-opus-r1";
const faults = JSON.parse(readFileSync(`${scratch}/faults.json`, "utf8"));
const name = process.env.FAULT;
if (name && !faults[name]) throw new Error(`unknown fault ${name}`);

export default {
  root: backend,
  resolve: { alias: { "@src": `${backend}/src` } },
  plugins: [{
    name: "reviewer-fault",
    enforce: "pre",
    transform(code, id) {
      if (!name) return undefined;
      const { file, from, to } = faults[name];
      if (!id.split("?")[0].endsWith(`/src/${file}`)) return undefined;
      if (code.split(from).length !== 2) throw new Error(`fault ${name}: text found ${code.split(from).length - 1} times`);
      return { code: code.replace(from, () => to), map: null };
    },
  }],
  test: {
    globals: true,
    maxWorkers: 1,
    testTimeout: 120_000,
    hookTimeout: 30_000,
    include: ["src/**/*.test.ts", `${scratch}/*.probe.ts`],
  },
};
