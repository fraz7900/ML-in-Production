// The builder's test 714 alone, N times, nothing planted: how often is it red, and with what? Own database only.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const scratch = new URL("../", import.meta.url).pathname;
const N = Number(process.argv[2] ?? 20);
let red = 0;
for (let i = 0; i < N; i++) {
  spawnSync("node", [`${scratch}run.mjs`, `repeat714-${i}`, "tests", "-", "-t", "714:", "src/staff/k3k-repro"], { stdio: "ignore", env: process.env });
  const log = readFileSync(`${scratch}logs/repeat714-${i}.log`, "utf8");
  if (!log.includes("exit 0")) { red++; console.log(i, log.split("\n").find((l) => l.startsWith("AssertionError"))); }
}
console.log(`${red} red of ${N}`);
