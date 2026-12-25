// Faults of the build, in the scratch copy of 7ba06cf0 only (build.test.ts runs a real tsc, so a plugin cannot reach it).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const backend = join(here, "h1/projects/yaarian/services/backend");
const faults = {
  none: ["src/index.ts", "", ""],
  testsBuilt: ["tsconfig.build.json", '"include": [],\n  "files": ["src/index.ts"]', '"include": ["src/index.ts", "src/test-db.ts"]'],
  migrationsFromCwd: ["src/db.ts", 'new URL("../migrations/", import.meta.url)', 'new URL(`file://${process.cwd()}/migrations/`)'],
  noSigterm: ["src/index.ts", 'process.on("SIGTERM", shutdown);', ""],
};
for (const [name, [file, from, to]] of Object.entries(faults)) {
  const path = join(backend, file);
  const before = readFileSync(path, "utf8");
  if (!before.includes(from)) throw new Error(name);
  writeFileSync(path, before.replace(from, () => to));
  const run = spawnSync("node_modules/.bin/vitest", ["run", "--root", "services/backend", "src/build.test.ts", "--fsModuleCache=false"],
    { cwd: join(here, "h1/projects/yaarian"), encoding: "utf8" });
  writeFileSync(path, before);
  writeFileSync(join(here, `h1-fault-${name}.log`), run.stdout + run.stderr);
  console.log(name, run.status === 0 ? "green" : "RED", (run.stdout + run.stderr).match(/(AssertionError|Error): [^\n]*/)?.[0] ?? "");
}
// Does a later build remove what an earlier one left?
const stale = join(backend, "dist/gone.test.js");
writeFileSync(stale, "// from an earlier build\n");
const build = spawnSync("npm", ["run", "build:server"], { cwd: backend, encoding: "utf8" });
console.log("build", build.status, "leftover still there:", existsSync(stale));
