// Scratch of the S6b2a1 round-2 review (Opus). SUITE=1: the repository's own tests; else my *.check.ts.
// FAULT=<name> changes one source while it loads and writes a line with "LOADED" as the proof.
import { appendFileSync } from "node:fs";
import { plant } from "./faults.mjs";

const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra";
const mine = `${top}/data/t052-s6b2a1r2-o`;
const backend = `${top}/projects/yaarian/services/backend`;
const erase = `${backend}/src/safety/erase`;
const suite = process.env.SUITE === "1", fault = process.env.FAULT;

export default {
  root: suite ? backend : mine,
  plugins: [{
    name: "scratch-imports",
    enforce: "pre" as const,
    async resolveId(this: any, source: string, importer: string | undefined) {
      if (!importer?.includes("/t052-s6b2a1r2-o/") || !source.startsWith("@erase/")) return null;
      return this.resolve(`./${source.slice(7)}`, `${erase}/loop.ts`, { skipSelf: true });
    },
    transform(source: string, id: string) {
      if (!fault) return null;
      const code = plant(fault, id.split("?")[0], source);
      if (code === null) return null;
      appendFileSync(process.env.MARK!, `LOADED ${fault}\n`);
      return { code, map: null };
    },
  }],
  test: { globals: !suite, silent: false, include: suite ? ["src/**/*.test.ts"] : ["*.check.ts"],
    testTimeout: suite ? 15_000 : 1_500_000, hookTimeout: 60_000 },
};
