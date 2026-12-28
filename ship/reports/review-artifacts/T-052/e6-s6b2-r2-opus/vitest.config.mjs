// Scratch of the S6b2 round 2 review (Opus). Runs *.check.ts here, or with TESTS=repo the repository's own tests, against the
// reviewed sources. FAULT=<name> changes one source text while it loads and prints FAULT LOADED; no tracked file changes.
import { appendFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";

const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus";
const backend = `${top}/projects/yaarian/services/backend`;
const mine = `${top}/data/t052-s6b2r2-o`;
const erase = `${backend}/src/safety/erase`;
const name = process.env.FAULT;
const repo = process.env.TESTS === "repo";
if (name && !FAULTS[name]) throw new Error(`no fault ${name}`);

export default {
  root: repo ? backend : mine,
  plugins: [{
    name: "scratch",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!importer?.includes("/t052-s6b2r2-o/")) return null;
      if (source.startsWith("@erase/")) return this.resolve(`./${source.slice(7)}`, `${erase}/loop.ts`, { skipSelf: true });
      if (source.startsWith("@src/")) return this.resolve(`./${source.slice(5)}`, `${backend}/src/app.ts`, { skipSelf: true });
      if (source.startsWith("@old/")) return this.resolve(`./${source.slice(5)}`, `${mine}/old/${erase.slice(top.length + 1)}/loop.ts`, { skipSelf: true });
      if (importer.includes("/old/") && !source.startsWith(".") && !source.startsWith("/") && !source.startsWith("node:")) {
        return this.resolve(source, `${erase}/loop.ts`, { skipSelf: true });
      }
      return null;
    },
    transform(code, id) {
      if (!name) return null;
      const { file, from, to } = FAULTS[name];
      if (id.split("?")[0] !== `${backend}/src/${file}`) return null;
      const parts = code.split(from);
      if (parts.length !== 2) throw new Error(`FAULT ${name}: the text is there ${parts.length - 1} times`);
      appendFileSync(`${mine}/faults-loaded.txt`, `FAULT LOADED ${name} ${process.pid}\n`);
      return { code: parts.join(to), map: null };
    },
  }],
  test: repo
    ? { testTimeout: 15_000, hookTimeout: 15_000, exclude: ["data/**", "**/node_modules/**", "**/zz-s4b-head-privacy.test.ts"] }
    : { globals: true, silent: false, include: ["*.check.ts"], testTimeout: 1_500_000, hookTimeout: 60_000 },
};
