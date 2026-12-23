// Runs one test file against each broken copy, two at a time. Usage: run-mutants.mjs <test file> <copy>...
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [file, ...names] = process.argv.slice(2);
const run = (name) => new Promise((resolve) => {
  const cwd = join(here, "copies", name, "services/backend");
  const report = join(cwd, "report.json");
  const child = spawn("npx", ["--no-install", "vitest", "run", file, "--maxWorkers=1", "--testTimeout=20000",
    "--reporter=json", `--outputFile=${report}`], { cwd, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  child.stderr.on("data", (chunk) => { err += chunk; });
  child.on("close", () => {
    if (!existsSync(report)) { console.log(name, "NO REPORT", err.slice(-400)); resolve(); return; }
    const result = JSON.parse(readFileSync(report, "utf8"));
    const red = result.testResults.flatMap((f) => f.assertionResults).filter((t) => t.status === "failed").map((t) => t.title);
    console.log(`${name}: ${result.numPassedTests} green, ${red.length} red${red.map((t) => `\n    ${t}`).join("")}`);
    resolve();
  });
});
const queue = [...names];
await Promise.all([0, 1].map(async () => { while (queue.length) await run(queue.shift()); }));
