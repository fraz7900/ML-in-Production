// Runs the builder's table against planted faults, three at a time, and says which case saw it. The five long rows that cut at
// every call run only for a fault that no other row saw. Usage: node mutate.mjs [<first digits> ...]
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const only = process.argv.slice(2);
const names = readdirSync(at("mutants/")).filter((name) => name.endsWith(".sh") && (!only.length || only.some((one) => name.startsWith(one)))).sort();
const table = (name, flag) => new Promise((resolve) => {
  const child = spawn(process.execPath, ["--import", "tsx", flag, at("table.test.ts")], {
    cwd: at("../../projects/yaarian/"), env: { ...process.env, SCRIPT: at(`mutants/${name}`) } });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  child.on("close", () => {
    const red = [...new Set([...out.matchAll(/✖ (.+?) \(\d/g)].map((hit) => hit[1]))].filter((one) => !one.startsWith("yaarian.sh"));
    resolve({ red, passed: Number(/ℹ pass (\d+)/.exec(out)?.[1] ?? NaN), out });
  });
});
const run = async (name) => {
  const from = Date.now();
  let seen = await table(name, "--test-skip-pattern=cut off at every call");
  let how = "short rows";
  if (!seen.red.length) { seen = await table(name, "--test-name-pattern=cut off at every call"); how = "only the rows that cut at every call"; }
  console.log(`${name}: ${seen.red.length ? `seen by ${seen.red.length} (${how}): ${seen.red.slice(0, 3).join(" | ")}` : `NOT SEEN (last pass count ${seen.passed})`}, ${((Date.now() - from) / 1000).toFixed(0)} s`);
};
const queue = [...names];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
