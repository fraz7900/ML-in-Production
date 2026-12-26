// node data/k3r2o/checks.mjs <log prefix> <file filters...>: the touched tests (one run, one worker), and beside them typecheck
// and lint, which use no database.
import { spawn } from "node:child_process";
import { appendFileSync, openSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const root = new URL("../../projects/yaarian", import.meta.url).pathname;
const [prefix, ...tests] = process.argv.slice(2);
const start = (name, command, args, cwd) => new Promise((resolve) => {
  const file = `${here}logs/${prefix}-${name}.log`;
  const out = openSync(file, "w");
  spawn(command, args, { cwd, stdio: ["ignore", out, out] }).on("close", (status) => {
    if (name !== "run") appendFileSync(file, `\nexit ${status}\n`);
    console.log(name, status);
    resolve();
  });
});
await Promise.all([
  start("run", "node", [`${here}run.mjs`, `${prefix}-tests`, "tests", "none", ...tests], `${here}../..`),
  start("typecheck", "npm", ["run", "typecheck"], root),
  start("lint", "npm", ["run", "lint"], root),
]);
