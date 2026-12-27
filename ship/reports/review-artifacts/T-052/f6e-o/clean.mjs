// A clean copy of the head (git archive, no dist/), as CI has it: the tests of the operator command and the one test that builds dist/, in Vitest's own order.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
const cwd = "data/f6e-o/clean/projects/yaarian";
if (fs.existsSync(cwd + "/services/backend/dist")) throw Error("not clean");
const files = ["src/build.test.ts", "src/safety/erase/closings.test.ts", "src/safety/erase/f6b.test.ts", "src/safety/erase/f6d.test.ts"];
const r = spawnSync("node_modules/.bin/vitest", ["run", "--root", "services/backend", "--maxWorkers", "1", "-t", "dist/safety|go-on|setting|CLI|command|path|built|left-over|stack", ...files],
  { cwd, encoding: "utf8", timeout: 110_000, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_f6eo_test" } });
fs.writeFileSync("data/f6e-o/clean.log", r.stdout + r.stderr);
console.log(r.status, r.stdout.split("\n").filter((l) => /✓|×|FAIL|Cannot find|Tests|Test Files/.test(l)).join("\n").slice(0, 3500));
