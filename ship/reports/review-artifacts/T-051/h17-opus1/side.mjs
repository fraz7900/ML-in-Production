// Independent checks side by side inside one lock slot; prints each one's exit code, time and output when it ends.
// Usage: node side.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const YAARIAN = at("../../projects/yaarian");
const JOBS = [
  ["real containers, other cases", at("."), "bash", ["real.sh", "o2"]],
  ["migration-back.test.ts", `${YAARIAN}/services/backend`, "npx", ["--no-install", "vitest", "run", "src/migration-back.test.ts"]],
  ["typecheck of the scripts", YAARIAN, "npx", ["--no-install", "tsc", "--noEmit", "-p", "scripts/tsconfig.json"]],
  ["eslint of the changed test", YAARIAN, "npx", ["--no-install", "eslint", "scripts/server-command.test.ts"]],
  ["bash -n", YAARIAN, "bash", ["-n", "infra/server/yaarian.sh"]],
];
const codes = await Promise.all(JOBS.map(([title, cwd, command, args]) => new Promise((resolve) => {
  const since = Date.now();
  const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    console.log(`######## ${title}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s\n${out.trimEnd()}`);
    resolve(code);
  });
})));
process.exitCode = codes.some((code) => code !== 0) ? 1 : 0;
