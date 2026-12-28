// node run.mjs <log name> <fault or none> <vitest arguments...>
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const backend = `${here}../../projects/yaarian/services/backend`;
const [log, fault, ...rest] = process.argv.slice(2);
const own = !rest.includes("--plain");
const args = rest.filter((arg) => arg !== "--plain");
const result = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "1",
  ...(own ? ["--config", `${here}config.mjs`] : []), ...args], {
  cwd: backend, encoding: "utf8", maxBuffer: 1 << 28,
  env: { ...process.env, DEPLOY_ENV: "test", YAARIAN_DB_TESTS: "1", YAARIAN_TEST_DATABASE: "yaarian_t052t3r1o_test", FORCE_COLOR: "0",
    O_FAULT: fault === "none" ? "" : fault },
});
const text = `${result.stdout}\n${result.stderr}`;
writeFileSync(`${here}${log}.log`, text);
const keep = /LOADED|AssertionError|Error:|FAIL |Test Files|Tests |^\s*[×✗]|^P\d+ /;
const seen = new Set();
for (const line of text.split("\n")) {
  if (!keep.test(line) || seen.has(line)) continue;
  seen.add(line);
  console.log(line.slice(0, 260));
}
console.log(`exit ${result.status}`);
