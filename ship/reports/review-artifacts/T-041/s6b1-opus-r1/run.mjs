// node run.mjs <at once> <job>...   job = name[@fault]:file,file[:test name pattern]
// Each job is one vitest run with one worker. The log goes to logs/<name>[@fault].log in this folder.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
mkdirSync(`${here}/logs`, { recursive: true });
const [limit, ...jobs] = process.argv.slice(2);
const queue = [...jobs];
const clean = (text) => text.replace(/\x1b\[[0-9;]*m/g, "");
async function one(job) {
  const [label, files, pattern] = job.split(":");
  const fault = label.split("@")[1];
  const started = Date.now();
  const args = ["run", "--config", `${here}/vitest.config.ts`, "--fsModuleCache=false", ...files.split(","), ...(pattern ? ["-t", pattern] : [])];
  let out = "";
  const code = await new Promise((done) => {
    const child = spawn(`${backend}/../../node_modules/.bin/vitest`, args, { cwd: backend, env: { ...process.env, ...(fault ? { FAULT: fault } : {}) } });
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { out += chunk; });
    child.on("close", done);
  });
  out = clean(out);
  writeFileSync(`${here}/logs/${label}.log`, out);
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  const failed = [...new Set([...out.matchAll(/^\s+(?:×|FAIL)\s+(.*)$/gm)].map((m) => m[1]))].filter((l) => !l.includes(" > ")).slice(0, 6);
  const tests = out.match(/^\s+Tests\s+.*$/m)?.[0].trim() ?? "no result";
  console.log(`## ${label} exit ${code} ${seconds}s | ${tests}${failed.length ? `\n   ${failed.join("\n   ").slice(0, 900)}` : ""}`);
  for (const line of out.split("\n")) if (/^(combinations|poison|404 median|action beside|mixed rounds|left over|the same|\+ 1000|100 000)/.test(line)) console.log("   >", line);
  if (code && !failed.length) console.log(out.split("\n").filter((l) => /Error|error/.test(l)).slice(0, 6).join("\n"));
}
await Promise.all(Array.from({ length: Number(limit) }, async () => { while (queue.length) await one(queue.shift()); }));
