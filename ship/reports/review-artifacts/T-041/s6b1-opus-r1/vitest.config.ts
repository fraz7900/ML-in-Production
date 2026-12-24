// Reviewer's config: runs test files of the backend and of this folder. FAULT=<name of faults.json> puts one deliberate
// fault into a source file in memory; nothing on disk changes. A fault whose text is not found is an error.
import { appendFileSync, readFileSync } from "node:fs";

const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/t041-s6b1-opus-r1";
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
type Fault = { file: string; from: string; to: string };
const faults = JSON.parse(readFileSync(`${here}/faults.json`, "utf8")) as Record<string, Fault>;
const name = process.env.FAULT;
const fault = name ? faults[name] : undefined;
if (name && !fault) throw new Error(`no such fault: ${name}`);

export default {
  root: backend,
  plugins: [{
    name: "reviewer",
    enforce: "pre" as const,
    async resolveId(this: any, id: string, importer?: string) {
      if (!importer?.startsWith(here) || id.startsWith(".") || id.startsWith("/") || id.startsWith("node:")) return null;
      return this.resolve(id, `${backend}/src/app.ts`, { skipSelf: true });
    },
    transform(code: string, id: string) {
      if (!fault || id.split("?")[0] !== `${backend}/src/${fault.file}`) return null;
      if (code.split(fault.from).length !== 2) throw new Error(`fault ${name}: text found ${code.split(fault.from).length - 1} times`);
      appendFileSync(`${here}/applied.log`, `${name}\n`);
      return { code: code.replace(fault.from, () => fault.to), map: null };
    },
  }],
  test: {
    include: ["src/**/*.test.ts", `${here}/*.probe.test.ts`],
    maxWorkers: 1, silent: false, reporters: ["verbose"], testTimeout: 60_000, hookTimeout: 30_000,
  },
};
