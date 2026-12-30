// The backend's line test, typecheck and lint, side by side; prints each exit code.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const run = (name, cwd, command, args) => new Promise((resolve) => {
  const child = spawn(command, args, { cwd });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (c) => (out += c));
  child.on("close", (code) => { console.log(`== ${name}: exit ${code}\n${out.slice(-900)}`); resolve(); });
});
await Promise.all([
  run("vitest", `${root}services/backend`, "npx", ["--no-install", "vitest", "run", "src/migration-back.test.ts"]),
  run("typecheck", root, "npm", ["run", "typecheck"]),
  run("lint", root, "npm", ["run", "lint"]),
]);
