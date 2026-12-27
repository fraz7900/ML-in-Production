// Runs the phone test 10 times at once while 8 busy loops (niced, about 25 s at most) compete for the CPU.
import { spawn } from "node:child_process";
import { once } from "node:events";

const COPIES = 10;
const BUSY = 8;
const file = "scripts/phone-test-gaps.test.ts";
const loops = Array.from({ length: BUSY }, () =>
  spawn(process.execPath, ["-e", "const end = Date.now() + 25000; while (Date.now() < end);"], { stdio: "ignore" }));
const runs = await Promise.all(Array.from({ length: COPIES }, async () => {
  const child = spawn("node_modules/.bin/tsx", ["--test", file], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  const [code] = await once(child, "close");
  return { code, wait: /Ctrl-C ends the wait \((\d+)/.exec(out)?.[1], bad: out.match(/✖ .*/g) ?? [] };
}));
for (const loop of loops) loop.kill();
for (const run of runs) console.log(JSON.stringify(run));
