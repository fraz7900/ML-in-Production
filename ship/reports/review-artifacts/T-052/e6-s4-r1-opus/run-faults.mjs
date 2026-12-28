// node run-faults.mjs <database> <fault> [<fault> ...]: one whole run of consent-step.test.ts per fault, one after another.
// Run from services/backend. A red counts only with an AssertionError and a test count, and only if the fault was loaded.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const [database, ...names] = process.argv.slice(2);
for (const name of names) {
  const run = spawnSync("node", ["../../node_modules/vitest/vitest.mjs", "run", "--no-fsModuleCache", "--maxWorkers=1",
    "--config", `${here}vitest.config.mts`, "src/safety/erase/consent-step.test.ts"],
  { env: { ...process.env, FAULT: name, YAARIAN_TEST_DATABASE: database }, encoding: "utf8", timeout: 240_000 });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`${here}fault-${name}.log`, out);
  const loaded = readFileSync(`${here}faults-loaded.log`, "utf8").includes(` ${name} loaded`);
  const red = [...out.matchAll(/^\s+×\s+(.+?)\s+\d+ms$/gm)].map((m) => m[1]);
  const count = /^\s+Tests\s+(.+)$/m.exec(out)?.[1] ?? "no count";
  console.log(`${name}: loaded=${loaded} assertion=${out.includes("AssertionError")} tests=${count}\n${red.map((r) => `    x ${r}`).join("\n")}`);
}
