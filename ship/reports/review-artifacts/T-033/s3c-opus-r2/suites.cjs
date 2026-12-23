/** Which suites do not start in the scratch copy, and why (first line). */
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const run = spawnSync("node_modules/.bin/jest", ["--maxWorkers=2", "-c", path.join(__dirname, "mut.jest.cjs")], {
  cwd: "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian",
  encoding: "utf8",
});
console.log([...run.stderr.matchAll(/^FAIL .*$/gm)].map((m) => m[0]).join("\n"));
console.log([...new Set([...run.stderr.matchAll(/^.*(Cannot find module|SyntaxError|ENOENT|Error:).*$/gm)].map((m) => m[0]))].slice(0, 10).join("\n"));
