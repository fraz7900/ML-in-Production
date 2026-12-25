// Copies the app's source and tests into this folder, puts one fault in, and runs tests against the copy.
// node run.mjs probe <file>             my own probe on the unchanged code
// node run.mjs faults <set> [name ...]  the slice's own tests against each fault of the set (p8b, p11, p10b)
// No tracked file is touched; every fault has its own jest cache.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { sets, tests } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const [mode, which, ...wanted] = process.argv.slice(2);
const own = mode === "probe" ? which : null;
const todo = own ? { [`probe-${own}`]: [] }
  : Object.fromEntries(Object.entries(sets[which]).filter(([name]) => wanted.length === 0 || wanted.includes(name)));

for (const [name, changes] of Object.entries(todo)) {
  const dir = join(here, "copies", own ? name : `${which}-${name}`);
  mkdirSync(dir, { recursive: true });
  for (const part of ["src", "test-support", "__tests__"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
  cpSync(join(app, "App.tsx"), join(dir, "App.tsx"));
  if (own) for (const file of [`${own}.test.ts`, "mini.ts"]) cpSync(join(here, file), join(dir, "__tests__", file));
  for (const [file, from, into] of changes) {
    const path = join(dir, "src", file);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: the place in ${file} is there ${text.split(from).length - 1} times`);
    writeFileSync(path, text.replace(from, () => into));
  }
  const config = {
    preset: "jest-expo", rootDir: app, roots: [dir], cacheDirectory: join(here, "cache", own ? name : `${which}-${name}`),
    testRegex: own ? [`/${own}\\.test\\.ts$`] : [tests[which]],
    modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
    moduleNameMapper: { "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
  };
  const file = join(dir, "jest.config.json");
  writeFileSync(file, JSON.stringify(config, null, 2));
  const done = spawnSync(join(root, "node_modules/.bin/jest"), ["-c", file, "--ci", "-w", "2"], { cwd: app, encoding: "utf8", maxBuffer: 1e8 });
  const out = done.stdout + done.stderr;
  writeFileSync(join(dir, "jest.log"), out);
  if (own) { writeFileSync(join(here, `${own}.log`), out); console.log(out.slice(0, 14000)); continue; }
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2)))];
  const ran = /Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN";
  const line = `${done.status === 0 ? "GREEN" : "red  "} ${which} ${name} | ${ran}${failed.length > 0 ? ` | ${failed.slice(0, 2).join(" ; ")}` : ""}`;
  console.log(line);
  appendFileSync(join(here, "faults.log"), `${line}\n`);
}
