// How near are the two time tests to their limits (20 ms, 500 ms)? The whole bio test, then the time tests alone; one run at a time and 12 at once.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
const here = (name) => new URL(name, import.meta.url).pathname;
mkdirSync(here("./clock/"), { recursive: true });
let runs = 0;
const run = (extra) => new Promise((done) => {
  const file = here(`./clock/${runs += 1}.json`);
  const child = spawn(here("../../projects/yaarian/node_modules/.bin/vitest"), ["run", "--config", here("./vitest.config.mjs"), "--reporter", "json", "--outputFile", file, ...extra],
    { cwd: here("../../projects/yaarian/packages/shared/"), env: { ...process.env, FAULT: "none", NO_COLOR: "1" }, stdio: "ignore" });
  child.on("close", () => {
    const tests = JSON.parse(readFileSync(file, "utf8")).testResults[0].assertionResults.filter((one) => one.title.startsWith("answers at once"));
    done(tests.map((one) => [one.duration, one.status]));
  });
});
for (const [name, extra] of [["whole file", []], ["time tests alone", ["-t", "answers at once"]]]) for (const [width, rounds] of [[1, 6], [12, 2]]) {
  const all = [];
  for (let round = 0; round < rounds; round += 1) all.push(...await Promise.all(Array.from({ length: width }, () => run(extra))));
  const most = (at) => Math.max(...all.map((one) => one[at][0])).toFixed(1);
  const red = all.filter((one) => one.some(([, status]) => status !== "passed")).length;
  console.log(`${name.padEnd(17)} ${String(width).padStart(2)} at once, ${all.length} runs: colons at most ${most(0)} ms of 20, long texts at most ${most(1)} ms of 500, red runs ${red}`);
}
