// node run.mjs <names,comma> <file> [-t pattern]: one vitest run per breakage, a short summary each. Run from the root.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const [names, ...rest] = process.argv.slice(2);
for (const name of names.split(",")) {
  const began = Date.now();
  const { stdout, stderr, status } = spawnSync("projects/yaarian/node_modules/.bin/vitest",
    ["run", "--config", "data/t041-s5c3d-opus-r1/vitest.config.mjs", "--no-cache", "--fsModuleCache=false", "--reporter=verbose", ...rest],
    { encoding: "utf8", timeout: 200_000, env: { ...process.env, ...(name === "none" ? {} : { MUTANT: name }), NO_COLOR: "1" } });
  const text = stdout + stderr;
  appendFileSync("data/t041-s5c3d-opus-r1/runs.txt", `\n##### ${name} ${rest.join(" ")} exit ${status}\n${text}`);
  const lines = text.split("\n");
  const keep = lines.filter((line) => /^\s+(Tests|Test Files) |^\s*× |^(AssertionError|Error|TypeError)|MODEL/.test(line)).map((line) => line.trim().slice(0, 260));
  console.log(`${name}: exit ${status}, ${Date.now() - began} ms\n  ${[...new Set(keep)].join("\n  ")}`);
}
