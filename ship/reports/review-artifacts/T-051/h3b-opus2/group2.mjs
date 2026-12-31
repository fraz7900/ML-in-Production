// The whole try-out, typecheck and eslint on scripts, side by side under one hold of the lock.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../projects/yaarian", import.meta.url));
const run = (name, command, args) => new Promise((resolve) => {
  const begin = Date.now();
  const child = spawn(command, args, { cwd });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => resolve(`######## ${name}: exit ${code}, ${((Date.now() - begin) / 1000).toFixed(0)} s\n${out}`));
});
const all = await Promise.all([
  run("try-out", "npx", ["--no-install", "tsx", "scripts/try-front-door.ts", "yaarian-backend:t051-h9a"]),
  run("typecheck", "npm", ["run", "typecheck"]),
  run("eslint scripts", "npx", ["--no-install", "eslint", "scripts"]),
]);
for (const one of all) console.log(one);
