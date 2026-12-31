// Runs independent parts side by side inside one lock, and prints each part's output whole. Usage: node together.mjs real | static
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const YAARIAN = at("../../projects/yaarian");
const npx = (...args) => ["npx", ["--no-install", ...args], YAARIAN];
const GROUPS = {
  real: ["o1", "o2", "o3"].map((name) => ["bash", [at("real.sh"), name], at(".")]),
  // At most four copies of the table side by side.
  table: [npx("tsx", "scripts/server-command.test.ts"), ["node", [at("faults.mjs"), "1", "2", "3"], at(".")]],
  faults: [["node", [at("faults.mjs"), "4", "5", "6", "7"], at(".")]],
  static: [npx("tsc", "-p", "scripts/tsconfig.json", "--noEmit"), npx("eslint", "scripts/server-command.test.ts"),
    ["bash", ["-n", "infra/server/yaarian.sh"], YAARIAN]],
};
await Promise.all(process.argv.slice(2).flatMap((group) => GROUPS[group]).map(([program, args, cwd]) => new Promise((resolve) => {
  const since = Date.now();
  const child = spawn(program, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    console.log(`######## ${program} ${args.join(" ")}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s\n${out}`);
    resolve();
  });
})));
