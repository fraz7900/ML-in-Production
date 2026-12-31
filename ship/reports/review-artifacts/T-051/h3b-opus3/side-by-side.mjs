// Runs independent lanes at the same time under the one lock the caller holds; within a lane one after the other.
// Usage: node data/h3b-review3/side-by-side.mjs <doors|whole>. Prints each command's output whole when it has ended.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const yaarian = `${root}projects/yaarian`;
const mine = (file, ...args) => ["node", [`data/h3b-review3/${file}`, ...args], root];
const lanes = {
  doors: [[mine("names.mjs", "internal")], [mine("names.mjs", "real")], [mine("names.mjs", "real", "old")], [mine("broken-answer.mjs")]],
  cut: [[mine("faults.mjs", "http2-answer-cut")], [mine("faults.mjs", "http2-answer-cut-old")]],
  repair: [[mine("faults.mjs", "http2-answer-cut-repaired")], [mine("faults.mjs", "repaired-nothing-planted")], [mine("h2-limit.mjs")]],
  // At most three server sets at once, as in round 2, and one compiler.
  whole: [
    [["npx", ["--no-install", "tsx", "scripts/try-front-door.ts", "yaarian-backend:t051-h9a"], yaarian]],
    [mine("faults.mjs", "tls-rows-left-out", "crlf-name-not-sent")],
    [mine("faults.mjs", "long-name-too-short", "refused-body-always-502")],
    [["npx", ["--no-install", "eslint", "scripts"], yaarian], ["npm", ["run", "typecheck"], yaarian]],
  ],
}[process.argv[2]];
const run = ([command, args, cwd]) => new Promise((resolve) => {
  const start = Date.now();
  const child = spawn(command, args, { cwd });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    console.log(`\n================ ${command} ${args.join(" ")}: exit ${code} after ${Math.round((Date.now() - start) / 1000)} s\n${out}`);
    resolve();
  });
});
await Promise.all(lanes.map(async (lane) => { for (const one of lane) await run(one); }));
