// Who prints the listener warnings? From services/backend: node ../../../../data/j3i-o/warn.mjs NAME head|base file...
// base: the three changed files as they stood at 7fae2485, put in while vitest loads them.
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const [name, which, ...files] = process.argv.slice(2);
const changed = ["index-shutdown.test.ts", "lock-sites.test.ts", "lock-sites.ts"];
const whole = {};
if (which === "base") for (const file of changed) {
  whole[file] = `${HERE}base-${file}.txt`;
  writeFileSync(whole[file], execFileSync("git", ["show", `7fae2485:./src/${file}`]));
}
const mark = `${HERE}logs/${name}.loaded`;
writeFileSync(mark, "");
const started = performance.now();
const run = spawnSync("npm", ["test", "--", "--config", `${HERE}vitest.config.mjs`, ...files, "--reporter=verbose", "--maxWorkers=1"], {
  encoding: "utf8", timeout: 500_000,
  env: { ...process.env, YAARIAN_TEST_DATABASE: "yaarian_j3io_test", TMPDIR: `${HERE}tmp`, NODE_OPTIONS: "--trace-warnings",
    J3IO_FAULT: JSON.stringify({ name: `${which}`, files: {}, whole, mark }) },
});
const out = `${run.stdout}${run.stderr}`;
writeFileSync(`${HERE}logs/${name}.log`, out);
const warnings = [...out.matchAll(/^.*MaxListenersExceededWarning.*$/gm)].map((m) => m[0].slice(0, 200));
console.log(name, which, "exit", run.status, `${Math.round((performance.now() - started) / 1000)}s`, /Test Files\s+(.*)/.exec(out)?.[1], "|", /Tests\s+(.*)/.exec(out)?.[1], "| listener warnings", warnings.length, JSON.stringify([...new Set(warnings)]));
