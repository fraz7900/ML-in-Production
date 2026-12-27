// Review only: node faultrun.mjs <test path regex> <fault>...; the app's own tests with one fault each, at most three at a time.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const [pattern, ...faults] = process.argv.slice(2);
const queue = [...faults];
const one = (fault) => new Promise((done) => {
  const child = spawn(process.execPath, [path.join(here, "run.mjs"), `fault-${fault}`, pattern], { cwd: here, env: { ...process.env, FAULT: fault, APPSIDE: "1" }, stdio: "ignore" });
  child.on("exit", () => {
    const log = readFileSync(path.join(here, `log-fault-${fault}.txt`), "utf8");
    const marks = readFileSync(path.join(here, "marks.txt"), "utf8").split("\n");
    const red = [...new Set(log.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(0, 170)))];
    console.log(`${fault}: put ${marks.filter((m) => m.startsWith(`put ${fault} `)).length}, ran ${marks.filter((m) => m === `ran ${fault}`).length}; ${log.split("\n").find((line) => line.startsWith("Tests:"))}\n   ${red.slice(0, 8).join("\n   ")}`);
    done();
  });
});
const worker = async () => { while (queue.length > 0) await one(queue.shift()); };
await Promise.all([worker(), worker(), worker()]);
