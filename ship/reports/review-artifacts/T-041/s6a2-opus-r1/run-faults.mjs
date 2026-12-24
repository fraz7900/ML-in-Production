// Applies each fault of faults.json (or those named) in memory and runs the slice's own test files against it.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const backend = fileURLToPath(new URL("../../projects/yaarian/services/backend", import.meta.url));
const vitest = fileURLToPath(new URL("../../projects/yaarian/node_modules/.bin/vitest", import.meta.url));
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(JSON.parse(readFileSync(`${here}faults.json`, "utf8")));
for (const name of names) {
  const files = ["src/talk/reads.test.ts", "src/talk/facts.test.ts", "src/talk/routes.test.ts"];
  const { stdout, stderr } = spawnSync(vitest, ["run", "--config", `${here}vitest.config.mjs`, "--maxWorkers=1",
    "--fsModuleCache=false", "--reporter=verbose", ...files], { cwd: backend, encoding: "utf8", env: { ...process.env, FAULT: name } });
  const out = stdout + stderr;
  const red = (file) => (out.match(new RegExp(`^ *[×✗] src/talk/${file}\\.test\\.ts`, "gm")) ?? []).length;
  const summary = /^ *Tests .*$/m.exec(out)?.[0].trim() ?? "no summary";
  console.log(`${name}: applied=${out.includes(`FAULT-APPLIED ${name}`)} red reads=${red("reads")} facts=${red("facts")} routes=${red("routes")} | ${summary}`);
}
