// Independent test runs side by side. Usage from projects/yaarian: node ../../data/f7-o/jobs.mjs <older|load>
import { spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const erase = (name) => `src/safety/erase/${name}.test.ts`;
const JOBS = {
  // Do the older tests catch what stayed green in F7? And do my probes turn red under the same fault?
  older: [
    { name: "o1-f6c", fault: "o1", args: [erase("f6c"), "-t", "598"] },
    { name: "o1-f6d-guards", fault: "o1", args: [erase("f6d-guards")] },
    { name: "o1-f6d", fault: "o1", args: [erase("f6d"), "-t", "750"] },
    { name: "o1-P4", fault: "o1", args: ["story.probe.ts", "-t", "P4"] },
    { name: "o2-closings", fault: "o2", args: [erase("closings"), "-t", "failing pair"] },
    { name: "o2-f6c-d", fault: "o2", args: [erase("f6c-d")] },
    { name: "o2-P5", fault: "o2", args: ["story.probe.ts", "-t", "P5"] },
    { name: "x5-f6d-guards", fault: "x5", args: [erase("f6d-guards"), "-t", "538"] },
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ name: `x5-story-${n}`, fault: "x5", args: ["f7-story", "-t", "while suspended|case 2"] })),
  ],
  // As the check on GitHub: two cores, four workers. Case 8 and the races beside older files of the same folder. No fault.
  load: [
    { name: "load-case8", cores: "0,1", args: ["f7-story", "-t", "case 8"] },
    { name: "load-clock", cores: "0,1", args: ["f7-clock"] },
    { name: "load-other1", cores: "0,1", args: [erase("reports-by-line"), erase("ended"), erase("f6b-hold")] },
    { name: "load-other2", cores: "0,1", args: [erase("f6d"), erase("loop"), erase("f6c")] },
  ],
  // False reds without a fault: case 8 where one core serves four workers, and case 5 with a pause of 300 ms (clock.probe.ts).
  slow: [
    { name: "slow-case8", cores: "2", args: ["f7-story", "-t", "case 8"] },
    { name: "slow-other1", cores: "2", args: [erase("reports-by-line"), erase("ended"), erase("f6b-hold")] },
    { name: "slow-other2", cores: "2", args: [erase("f6d"), erase("loop")] },
    { name: "slow-other3", cores: "2", args: [erase("f6d-guards"), erase("closings")] },
    { name: "pause-case5", args: ["clock.probe.ts", "-t", "case 5: erase"] },
  ],
};
const run = ({ name, fault, args, cores }) => new Promise((resolve) => {
  const vitest = ["node_modules/vitest/vitest.mjs", "run", "--config", here("./vitest.config.mjs"), ...args];
  const [command, all] = cores ? ["taskset", ["-c", cores, process.execPath, ...vitest]] : [process.execPath, vitest];
  const child = spawn(command, all, { env: { ...process.env, ...(fault && { FAULT: fault }) }, timeout: 110_000 });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    writeFileSync(here(`./job-${name}.log`), out);
    const lines = out.split("\n").filter((line) => /^\s+(×|✓) |AssertionError|Error: |^\s+Tests /.test(line)).map((line) => `   ${line.trim().slice(0, 170)}`);
    const text = `${name} exit=${code}\n${[...new Set(lines)].join("\n")}\n`;
    appendFileSync(here("./jobs-result.txt"), text);
    console.log(text);
    resolve();
  });
});
await Promise.all(JOBS[process.argv[2]].map(run));
