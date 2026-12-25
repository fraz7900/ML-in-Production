// One jest run of four files. Usage: node random.mjs APP_COPY shard SEED RUNS | node random.mjs APP_COPY named A,B,C,D
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [copy, kind, first, runs] = process.argv.slice(2);
const env = { ...process.env, ...(kind === "named" ? { SEEDS: first, TRACE: "1" } : { SEED: first, RUNS: runs }) };
const { stdout, stderr } = spawnSync(join(here, "../../projects/yaarian/node_modules/.bin/jest"),
  [`--cacheDirectory=${join(here, "cache", copy)}`, "--maxWorkers=4", `__tests__/${kind}`],
  { cwd: join(here, "copies", copy, "apps/mobile"), encoding: "utf8", env, maxBuffer: 1 << 29 });
const lines = stdout.split("\n");
if (kind === "shard") {
  const total = {};
  for (const line of lines) if (line.startsWith("{")) for (const [k, v] of Object.entries(JSON.parse(line))) total[k] = (total[k] ?? 0) + v;
  process.stdout.write(`${JSON.stringify(total)}\n${lines.filter((line) => /^[a-z].*: \d+ \(\d/.test(line)).join("\n") || "NOTHING FOUND"}\n`);
} else {
  writeFileSync(join(here, `trace-${copy}-${first.replaceAll(",", "-")}.txt`), stdout);
  for (const seed of new Set(first.split(","))) {
    const mine = lines.filter((line) => line.startsWith(`#${seed} `));
    const dead = mine.filter((line) => / DEAD /.test(line));
    process.stdout.write(`== ${seed}: ${dead.length === 0 ? "no dead card" : ""}\n`);
    for (const line of dead) {
      const id = /DEAD (\S+)/.exec(line)[1];
      const about = mine.filter((one) => one !== line && (one.includes(id) || / accept /.test(one) || /state .*true/.test(one)));
      process.stdout.write(`${line}\n${about.slice(-9).map((one) => `   ${one.replace(/"(kind|language|promptId|requester|recipient)":"[^"]*",/g, "").slice(0, 210)}`).join("\n")}\n`);
    }
  }
}
process.stdout.write(`${/^Tests:.*$/m.exec(stderr)?.[0]}  ${/^Time:.*$/m.exec(stderr)?.[0]}\n`);
