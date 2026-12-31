// Runs independent parts side by side inside one lock, and prints each part whole when it ends.
// Usage: node together.mjs first | table
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const YAARIAN = at("../../projects/yaarian");
const npx = (...args) => ["npx", ["--no-install", ...args], YAARIAN];
const HALF = "^status keeps its word";
const TABLE = "scripts/server-command.test.ts";
const GROUPS = {
  first: [...["commits", "o1", "o2"].map((name) => ["bash", [at("real.sh"), name], at(".")]),
    ["node", [at("faults.mjs"), "new"], at(".")], ["node", [at("../h14-review/links.mjs")], at(".")],
    npx("tsc", "-p", "scripts/tsconfig.json", "--noEmit"), npx("eslint", TABLE)],
  // The whole table in four parts that share nothing (each case has a folder and a lock of its own). Each split is a
  // pattern and its opposite, so every row is in exactly one part.
  table: [["name", "name"], ["name", "skip"], ["skip", "name"], ["skip", "skip"]].map(([a, b]) =>
    npx("tsx", `--test-${a}-pattern=${HALF}`, `--test-${b}-pattern=migration|image|container`, TABLE)),
};
await Promise.all(GROUPS[process.argv[2]].map(([program, args, cwd]) => new Promise((resolve) => {
  const since = Date.now();
  const child = spawn(program, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const shown = process.argv[2] === "table" ? out.split("\n").filter((l) => /^(ℹ|# )|✖|not ok/.test(l.trim())).join("\n") : out;
    console.log(`######## ${program} ${args.join(" ")}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s\n${shown}`);
    resolve();
  });
})));
