// Review only: node faults.mjs <log> <faults,comma> <test regex>. One fault per process, one worker each, 3 processes, the changed module never cached.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, list, tests] = process.argv.slice(2);
const queue = list.split(",");
const logs = [];
const one = (fault) => new Promise((resolve) => {
  const run = spawn(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "jest.config.js"), "--runInBand", "--forceExit", `--testPathPatterns=${tests}`], { cwd: app, env: { ...process.env, FAULT: fault, APPSIDE: "1" } });
  let all = "";
  run.stdout.on("data", (d) => { all += d; }); run.stderr.on("data", (d) => { all += d; });
  run.on("close", (code) => {
    const put = fault === "none" || all.includes(`fault ${fault} put in`);
    const red = [...new Set([...all.matchAll(/^\s+● (.*)$/gm)].map((m) => m[1].slice(0, 110)))];
    const sum = (all.match(/^Tests:.*$/m) ?? ["no summary"])[0];
    console.log(`${!put ? "NOT PUT IN" : code === 0 ? "NOT NOTICED" : "noticed"} ${fault} | ${sum} | ${red.slice(0, 2).join(" || ")}`);
    logs.push(`===== ${fault}\n${all}`); resolve();
  });
});
const worker = async () => { while (queue.length > 0) await one(queue.shift()); };
const t = Date.now();
await Promise.all([worker(), worker(), worker()]);
writeFileSync(path.join(here, `faults-${name}.txt`), logs.join("\n"));
console.log(`${Math.round((Date.now() - t) / 1000)} s`);
