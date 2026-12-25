// Replays single seeds with a trace, one after the other. Usage: node seeds.mjs SEED...
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
for (const seed of process.argv.slice(2)) {
  const { stdout } = spawnSync("node", [join(here, "run.mjs"), "__tests__/random2", "copy", seed, "1", "trace"], { encoding: "utf8", maxBuffer: 1 << 28 });
  writeFileSync(join(here, `trace-${seed}.txt`), stdout);
  const lines = stdout.split("\n");
  const dead = lines.filter((line) => / DEAD /.test(line));
  process.stdout.write(`== ${seed}: ${lines.filter((line) => /: \d+ \(\d/.test(line)).join(" / ") || "nothing found"}\n${dead.join("\n")}\n`);
  for (const line of dead) {
    const id = /DEAD (\S+)/.exec(line)[1];
    process.stdout.write(`${lines.filter((one) => one.includes(id) && one !== line).slice(0, 14).map((one) => `   ${one.slice(0, 330)}`).join("\n")}\n`);
  }
}
