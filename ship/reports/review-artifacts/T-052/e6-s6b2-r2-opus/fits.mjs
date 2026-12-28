// Does each fault's text stand exactly once in the reviewed source? Reads only.
import { readFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const src = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend/src";
for (const [name, f] of Object.entries(FAULTS)) {
  const n = readFileSync(`${src}/${f.file}`, "utf8").split(f.from).length - 1;
  console.log(name, n === 1 ? "fits" : `THERE ${n} TIMES`, f.what);
}
