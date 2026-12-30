// Takes the two listeners for a cut connection out of waiting.ts and runs only the cut test of waiting-review.test.ts, then
// puts everything back. Run under the lock, from services/backend.
import { spawnSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const FILE = `${ROOT}/projects/yaarian/services/backend/src/staff/waiting.ts`;
const SAVED = `${ROOT}/data/h9a-opus/waiting-review.test.ts`;
const PLACED = `${ROOT}/projects/yaarian/services/backend/src/staff/waiting-review.test.ts`;
const good = readFileSync(FILE, "utf8");
const bad = good.replace(/ {2}pool\.on\("connect".*\n {2}pool\.on\("error".*\n/, "");
if (bad === good) throw new Error("not planted");
renameSync(SAVED, PLACED);
try {
  writeFileSync(FILE, bad);
  const run = spawnSync("npx", ["vitest", "run", "src/staff/waiting-review.test.ts", "-t", "cut in the query", "--maxWorkers=1"],
    { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
  console.log((run.stdout + run.stderr).split("\n").filter((l) => l.trim()).slice(0, 22).join("\n"));
} finally {
  writeFileSync(FILE, good);
  renameSync(PLACED, SAVED);
}
