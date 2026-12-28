// node run-faults.mjs <new|old> [fault ...]: each fault alone, against the slice's new test file or the older tests it changed.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FAULTS } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const [set, ...only] = process.argv.slice(2);
const STAFF = "projects/yaarian/services/backend/src/staff/";
const files = set === "old"
  ? ["k3f-repro", "k3g-closings", "k3h-missing", "read-shape", "truth"].map((name) => `${STAFF}${name}.test.ts`)
  : set === "gaps" ? ["data/t052-t4-o/gaps.test.ts"] : [`${STAFF}asked-erased.test.ts`];
const names = only.length ? only : Object.keys(FAULTS).filter((name) => !name.startsWith("always_"));
const results = [];
for (const name of names) {
  const run = spawnSync(resolve(root, "projects/yaarian/node_modules/.bin/vitest"),
    ["run", "--reporter=verbose", "--config", resolve(here, "vitest.config.mjs"), ...files],
    { cwd: resolve(root, "projects/yaarian/services/backend"), encoding: "utf8", maxBuffer: 1 << 28,
      env: { ...process.env, NODE_ENV: "test", YAARIAN_TEST_DATABASE: "yaarian_t052t4o_test", FAULT: name } });
  const out = `${run.stdout}\n${run.stderr}`;
  writeFileSync(resolve(here, `fault-${set}-${name}.log`), out);
  const red = [...out.matchAll(/^ × .*?\.test\.ts > (.*)$/gm)].map((match) => match[1]);
  const where = [...out.matchAll(/^ ❯ \S*?([\w-]+\.test\.ts:\d+):\d+/gm)].map((match) => match[1]);
  const row = { name, loaded: (out.match(/FAULT-LOADED .*/g) ?? []).length, red: red.length, tests: red, where: [...new Set(where)],
    total: out.match(/^\s+Tests .*$/m)?.[0].trim() };
  results.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(resolve(here, `faults-${set}${only.length ? "-some" : ""}.json`), JSON.stringify(results, null, 1));
