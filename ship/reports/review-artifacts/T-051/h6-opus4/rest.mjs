// What was still open, side by side under one lock: the known faults, the lock with `status` alone, the mirror of Q3.
// Usage: node rest.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
await Promise.all([["faults-known.mjs"], ["real.mjs", "lock"], ["probes.mjs", "head", "last"]].map(([file, ...args]) => new Promise((resolve) => {
  const child = spawn("node", [at(file), ...args], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => (console.log(`== ${file} ${args.join(" ")}: exit ${code}\n${out}`), resolve()));
})));
