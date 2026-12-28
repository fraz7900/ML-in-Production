// Several faults in ONE run behind the lock: FAULTS=a,b,c gives each its own vitest project, so its own module graph.
// The repository's report tests run against each; the project's name stands at every result. No tracked file changes.
import { appendFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";

const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus";
const backend = `${top}/projects/yaarian/services/backend`;
const names = (process.env.FAULTS ?? "").split(",");
for (const name of names) if (!FAULTS[name]) throw new Error(`no fault ${name}`);

const fault = (name) => ({
  name: `fault-${name}`,
  enforce: "pre",
  transform(code, id) {
    const { file, from, to } = FAULTS[name];
    if (id.split("?")[0] !== `${backend}/src/${file}`) return null;
    const parts = code.split(from);
    if (parts.length !== 2) throw new Error(`FAULT ${name}: the text is there ${parts.length - 1} times`);
    appendFileSync(`${top}/data/t052-s6b2r2-o/faults-loaded.txt`, `FAULT LOADED ${name} ${process.pid}\n`);
    return { code: parts.join(to), map: null };
  },
});

export default {
  root: backend,
  test: {
    projects: names.map((name) => ({
      root: backend,
      plugins: [fault(name)],
      test: { name, include: ["src/safety/erase/report.test.ts"], exclude: ["data/**", "**/node_modules/**"], testTimeout: 15_000, hookTimeout: 15_000 },
    })),
  },
};
