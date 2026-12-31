// The four checks of point 6 and bash -n, side by side (different programs, one copy each). Usage: node checks.mjs
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const APP = at("../../projects/yaarian");
const CHECKS = [
  ["table", "npx", ["--no-install", "tsx", "scripts/server-command.test.ts"], APP],
  ["migration-back", "npx", ["--no-install", "vitest", "run", "src/migration-back.test.ts"], `${APP}/services/backend`],
  ["typecheck", "npm", ["run", "typecheck"], APP],
  ["lint", "npm", ["run", "lint"], APP],
  ["bash -n", "bash", ["-n", "infra/server/yaarian.sh"], APP],
  ["old script, for contrast", "node", [at("probes.mjs"), "old"], APP],
];
await Promise.all(CHECKS.map(([name, command, args, cwd]) => new Promise((resolve) => {
  const since = Date.now();
  const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("close", (code) => {
    const lines = out.split("\n");
    const show = name.startsWith("old") ? lines.filter((l) => /^(HOLDS|BROKEN|ERROR|exit)/.test(l))
      : [...lines.filter((l) => /not ok|✖|error/i.test(l)).slice(0, 25), ...lines.slice(-14)];
    console.log(`== ${name}: exit ${code}, ${((Date.now() - since) / 1000).toFixed(0)} s\n${show.join("\n")}`);
    resolve();
  });
})));
