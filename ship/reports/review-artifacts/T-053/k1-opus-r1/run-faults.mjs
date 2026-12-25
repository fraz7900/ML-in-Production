// One run after the other: the builder's new tests against each fault of faults.json.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const here = import.meta.dirname;
const vitest = `${here}/../../projects/yaarian/node_modules/.bin/vitest`;
const only = process.argv.slice(2);
const out = [];
for (const { name } of JSON.parse(readFileSync(`${here}/faults.json`, "utf8"))) {
  if (only.length && !only.includes(name)) continue;
  const run = spawnSync(vitest, ["run", "--config", `${here}/fault.config.mts`, "--fsModuleCache=false", "--maxWorkers=1", "src/staff/"],
    { env: { ...process.env, FAULT: name, NO_COLOR: "1" }, encoding: "utf8", timeout: 170_000 });
  const text = run.stdout + run.stderr;
  const failed = [...new Set([...text.matchAll(/^\s*FAIL\s+(.*)$/gm)].map((m) => m[1].slice(0, 160)))];
  const errors = [...new Set([...text.matchAll(/^(?:\w*Error: .*)$/gm)].map((m) => m[0].slice(0, 200)))];
  const line = { name, exit: run.status, tests: /^\s*Tests\s+(.*)$/m.exec(text)?.[1], failed: failed.slice(0, 4), errors: errors.slice(0, 3) };
  out.push(line);
  process.stdout.write(`${JSON.stringify(line)}\n`);
}
writeFileSync(`${here}/faults.out.json`, JSON.stringify(out, null, 1));
