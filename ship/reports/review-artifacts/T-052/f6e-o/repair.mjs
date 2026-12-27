// The smallest repair of 730, tried on the clean copy (repair.config.mjs), beside the tests of point 588.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
const files = ["src/safety/erase/f6b.test.ts", "src/safety/erase/f6d.test.ts", "src/safety/erase/closings.test.ts", "src/calls-off.test.ts", "src/calls-must-end-app.test.ts", "src/auth/invitations.test.ts"];
const r = spawnSync("node_modules/.bin/vitest", ["run", "--config", "../../repair.config.mjs", "--reporter=verbose", ...files],
  { cwd: "data/f6e-o/clean/projects/yaarian", encoding: "utf8", timeout: 110_000, env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_f6eo_test" } });
fs.writeFileSync("data/f6e-o/repair.log", r.stdout + r.stderr);
console.log(r.status, (r.stdout + r.stderr).split("\n").filter((l) => /Tests |Test Files|FAIL|dist\/safety|603, 593|751:|ERASING/.test(l)).map((l) => l.slice(0, 230)).join("\n"));
console.log(fs.readFileSync("data/f6e-o/marks.log", "utf8").split("\n").filter((l) => l.startsWith("repair")).join("\n"));
