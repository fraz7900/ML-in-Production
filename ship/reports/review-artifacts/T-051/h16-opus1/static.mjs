// Reviewer O: typecheck of the backend and of scripts/, then eslint on the changed files. Run from projects/yaarian.
import { spawnSync } from "node:child_process";

const STEPS = [
  ["tsc", ["--noEmit", "-p", "services/backend/tsconfig.json"]],
  ["tsc", ["--noEmit", "-p", "scripts/tsconfig.json"]],
  ["eslint", ["services/backend/src/index.ts", "services/backend/src/app.test.ts", "scripts/look.test.ts"]],
];
for (const [tool, args] of STEPS) {
  const run = spawnSync(`node_modules/.bin/${tool}`, args, { encoding: "utf8" });
  console.log(`${tool} ${args.join(" ")}: exit ${run.status}\n${run.stdout}${run.stderr}`);
}
