// Runs the slice's own tests against each broken copy, two at a time, and prints which tests turn red.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const names = process.argv.slice(2);
const run = (name) => new Promise((resolve) => {
  const file = name.startsWith("m9") ? "src/lock-sites.pstatic-s5d2.test.ts" : "src/auth/replace.test.ts";
  const child = spawn("npx", ["--no-install", "vitest", "run", file, "--maxWorkers=1", "--testTimeout=15000", "--reporter=json"],
    { cwd: join(here, "copies", name, "services/backend"), stdio: ["ignore", "pipe", "ignore"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.on("close", () => {
    const start = out.indexOf('{"numTotalTestSuites"');
    if (start < 0) { console.log(name, "NO RESULT", out.slice(-400)); resolve(); return; }
    const result = JSON.parse(out.slice(start).trim().split("\n")[0]);
    const red = result.testResults.flatMap((f) => f.assertionResults).filter((t) => t.status === "failed").map((t) => t.title);
    console.log(`${name}: ${result.numPassedTests} green, ${red.length} red${red.map((t) => `\n    ${t}`).join("")}`);
    resolve();
  });
});
const queue = [...names];
await Promise.all([0, 1].map(async () => { while (queue.length) await run(queue.shift()); }));
