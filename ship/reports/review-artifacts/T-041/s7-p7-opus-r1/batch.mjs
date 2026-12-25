// As run.mjs, but one jest run for all faults of a set: one project, one copy and one cache for each fault.
// node batch.mjs <set> [probe ...]   the set's faults, and my probes on the unchanged code in the same run
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { sets, tests } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const [set, ...probes] = process.argv.slice(2);
const todo = [...Object.entries(sets[set]).map(([name, changes]) => ({ name, changes, probe: null })), ...probes.map((probe) => ({ name: `probe-${probe}`, changes: [], probe }))];

const projects = todo.map(({ name, changes, probe }) => {
  const label = `${set}-${name}`;
  const dir = join(here, "copies", label);
  mkdirSync(dir, { recursive: true });
  for (const part of ["src", "test-support", "__tests__", "App.tsx"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
  if (probe) for (const file of [`${probe}.test.ts`, "mini.ts"]) cpSync(join(here, file), join(dir, "__tests__", file));
  for (const [file, from, into] of changes) {
    const path = join(dir, "src", file);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: the place in ${file} is there ${text.split(from).length - 1} times`);
    writeFileSync(path, text.replace(from, () => into));
  }
  return {
    displayName: name, preset: "jest-expo", rootDir: app, roots: [dir], cacheDirectory: join(here, "cache", label),
    testRegex: probe ? [`/${probe}\\.test\\.ts$`] : [tests[set]],
    modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
    moduleNameMapper: { "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
  };
});
const config = join(here, `batch-${set}.config.json`);
const result = join(here, `batch-${set}.result.json`);
writeFileSync(config, JSON.stringify({ rootDir: app, projects }, null, 2));
const done = spawnSync(join(root, "node_modules/.bin/jest"), ["-c", config, "--ci", "-w", "5", "--json", "--outputFile", result], { cwd: app, encoding: "utf8", maxBuffer: 2e8 });
writeFileSync(join(here, `batch-${set}.log`), done.stderr);
const { testResults } = JSON.parse(readFileSync(result, "utf8"));
for (const { name, probe } of todo) {
  const files = testResults.filter((one) => one.name.includes(`/copies/${set}-${name}/`));
  const all = files.flatMap((one) => one.assertionResults);
  const failed = all.filter((one) => one.status === "failed").map((one) => one.fullName);
  const broken = files.filter((one) => one.status === "failed" && one.assertionResults.length === 0).map((one) => `${one.name.split("/").pop()} did not run`);
  const bad = [...failed, ...broken];
  const line = `${all.length === 0 ? "NO TEST" : bad.length === 0 ? "GREEN" : "red  "} ${set} ${name} | ${all.length} tests, ${bad.length} red${bad.length > 0 ? ` | ${bad.slice(0, probe ? 9 : 2).join(" ; ")}` : ""}`;
  console.log(line);
  appendFileSync(join(here, "faults.log"), `${line}\n`);
}
