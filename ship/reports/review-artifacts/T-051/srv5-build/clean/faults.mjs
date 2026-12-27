// node data/srv5/clean/faults.mjs [times]: plants one fault in clean-text.ts, runs the case, puts the file back.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const file = `${root}projects/yaarian/services/backend/src/staff/clean-text.ts`;
const faults = {
  "whole-rest": ["const window = line.slice(from, from + WINDOW);", "const window = line.slice(from);"],
  // Only piles of combining marks: the marks are counted again from the first one for each new one. Same output.
  "marks-recounted": ["if (COMBINING.test(sign)) marks += 1;",
    "if (COMBINING.test(sign)) { const before = marks; marks = 0; for (let i = 0; i <= before; i += 1) marks += pile.charCodeAt(i) >= 0 ? 1 : 0; }"],
  // Also only piles, but the square is V8's substring search, which is very fast: how small a square is still seen.
  "pile-searched": ["if (COMBINING.test(sign)) marks += 1;", 'if (COMBINING.test(sign)) marks += pile.lastIndexOf("x") < 0 ? 1 : 2;'],
};
const times = Number(process.argv[2] ?? 3);
const original = readFileSync(file);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 16);

for (const [id, [from, to]] of Object.entries(faults)) {
  const text = original.toString("utf8");
  if (text.split(from).length !== 2) throw new Error(`${id}: not exactly once: ${from}`);
  for (let run = 1; run <= times; run += 1) {
    let result;
    try {
      writeFileSync(file, `${text.replace(from, () => to)}\nprocess.stdout.write("PLANT ${id} loaded\\n");\n`);
      result = spawnSync(process.execPath, [`${root}projects/yaarian/node_modules/vitest/vitest.mjs`, "run", "--config",
        `${root}data/srv5/clean/vitest.config.mjs`, "--reporter=verbose", "-t", "worst kinds"],
      { cwd: root, encoding: "utf8", timeout: 200_000 });
    } finally {
      writeFileSync(file, original);
    }
    const output = `${result.stdout}${result.stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
    writeFileSync(`${root}data/srv5/clean/logs/fault-${id}-${run}.txt`, output);
    const [, tenShort, long, ratio] = /PARTS (\d+) (\d+) RATIO ([\d.]+)/.exec(output) ?? [];
    const line = `${id} run ${run}: exit=${result.status} loaded=${output.includes(`PLANT ${id} loaded`)} `
      + `ten-short=${tenShort} long=${long} ratio=${ratio} case=${/worst kinds.*?(\d+)ms/.exec(output)?.[1]} ms `
      + `load=${loadavg()[0].toFixed(1)} | ${/(AssertionError|Error): [^\n]*/.exec(output)?.[0] ?? "no error"} `
      + `| restored=${readFileSync(file).equals(original)} sha=${hash(readFileSync(file))}`;
    console.log(line);
    appendFileSync(`${root}data/srv5/clean/logs/faults.txt`, `${line}\n`);
  }
}
