// Runs the author's table against each planted fault, three at a time, and says which case saw it.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const names = readdirSync(at("mutants/")).filter((name) => name.endsWith(".sh")).sort();
const run = (name) => new Promise((resolve) => {
  const child = spawn("npx", ["--no-install", "tsx", at("table.test.ts")], {
    cwd: at("../../projects/yaarian/"), env: { ...process.env, SCRIPT: at(`mutants/${name}`) } });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.on("close", () => {
    const red = [...new Set([...out.matchAll(/✖ (.+?) \(\d/g)].map((hit) => hit[1]))].filter((one) => one !== "yaarian.sh");
    const passed = /ℹ pass (\d+)/.exec(out)?.[1];
    console.log(`${name}: pass ${passed}, ${red.length ? `seen by ${red.length}: ${red.slice(0, 4).join(" | ")}` : "NOT SEEN"}`);
    resolve();
  });
});
const queue = [...names];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
