// Copies the app's source and tests into this folder, puts one fault in, and runs tests against the copy.
// node run.mjs probe <file>            random | probes, on the unchanged code
// node run.mjs faults [name ...]       the slices' own tests; TEST=random runs the random orders against the fault instead
// No tracked file is touched; every fault has its own jest cache. (After part 1's runner.)
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { faults } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const [set, ...wanted] = process.argv.slice(2);
const own = set === "probe" ? wanted[0] : process.env.TEST;
const todo = set === "probe" ? { [`probe-${own}`]: [] }
  : Object.fromEntries(Object.entries(faults).filter(([name]) => wanted.length === 0 || wanted.includes(name)));

for (const [name, changes] of Object.entries(todo)) {
  const dir = join(here, "copies", name);
  mkdirSync(dir, { recursive: true });
  for (const part of ["src", "test-support", "__tests__"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
  if (own) cpSync(join(here, `${own}.test.ts`), join(dir, "__tests__", `${own}.test.ts`));
  for (const [file, from, into] of changes) {
    const path = join(dir, "src", `${file}.ts`);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: the place in ${file} is there ${text.split(from).length - 1} times`);
    writeFileSync(path, text.replace(from, () => into));
  }
  const config = {
    preset: "jest-expo", rootDir: app, roots: [dir], cacheDirectory: join(here, "cache", name),
    testRegex: own ? [`/${own}\\.test\\.ts$`] : ["/(practice|askJoiner|callController|callRuntime|callScope|signedInApp)[^/]*\\.test\\.tsx?$"],
    modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
    moduleNameMapper: { "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
  };
  const file = join(dir, "jest.config.json");
  writeFileSync(file, JSON.stringify(config, null, 2));
  const done = spawnSync(join(root, "node_modules/.bin/jest"), ["-c", file, "--ci", "-w", "3"], { cwd: app, encoding: "utf8", maxBuffer: 1e8 });
  const out = done.stdout + done.stderr;
  writeFileSync(join(dir, "jest.log"), out);
  if (set === "probe") { console.log(out.slice(0, 12000)); continue; }
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2)))];
  const ran = /Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN";
  console.log(`${done.status === 0 ? "GREEN" : "red  "} ${name} | ${ran}${failed.length > 0 ? ` | ${failed.slice(0, 3).join(" ; ")}` : ""}`);
}
