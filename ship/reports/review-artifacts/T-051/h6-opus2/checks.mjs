// The builder's table, the backend's line test, typecheck, lint and `bash -n`, side by side; prints each exit code and time.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const run = (name, cwd, command, args) => new Promise((resolve) => {
  const from = Date.now();
  const child = spawn(command, args, { cwd });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (c) => (out += c));
  child.on("close", (code) => { console.log(`== ${name}: exit ${code}, ${((Date.now() - from) / 1000).toFixed(0)} s\n${out.slice(code ? -2500 : -420)}`); resolve(); });
});
await Promise.all([
  run("table", root, "npx", ["--no-install", "tsx", "scripts/server-command.test.ts"]),
  run("vitest", `${root}services/backend`, "npx", ["--no-install", "vitest", "run", "src/migration-back.test.ts"]),
  run("typecheck", root, "npm", ["run", "typecheck"]),
  run("lint", root, "npm", ["run", "lint"]),
  run("bash -n", root, "bash", ["-n", "infra/server/yaarian.sh"]),
]);
