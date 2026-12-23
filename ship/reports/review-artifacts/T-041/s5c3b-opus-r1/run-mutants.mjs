// node run-mutants.mjs <names,comma> <test files...>: one vitest run per mutant, one line per result. Run from the root.
import { spawnSync } from "node:child_process";

const [names, ...files] = process.argv.slice(2);
for (const name of names.split(",")) {
  const { stdout, stderr, status } = spawnSync("projects/yaarian/node_modules/.bin/vitest",
    ["run", "--config", "data/t041-s5c3b-opus-r1/vitest.config.mjs", "--root", ".", "--no-cache", "--globals", ...files],
    { encoding: "utf8", env: { ...process.env, ...(name === "none" ? {} : { MUTANT: name }), NO_COLOR: "1" } });
  const text = stdout + stderr;
  const totals = text.split("\n").filter((line) => /^\s+(Tests|Test Files) /.test(line)).map((line) => line.trim());
  const failed = text.split("\n").filter((line) => /^\s+× /.test(line)).map((line) => line.trim());
  console.log(`${name}: exit ${status}; ${totals.join("; ")}${failed.map((line) => `\n    ${line}`).join("")}`);
}
