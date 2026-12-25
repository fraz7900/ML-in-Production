// Copies the app's source and tests into this folder, puts one fault in, and runs tests against the copy.
// node run.mjs <set> [name ...]    sets: faults (the slices' own tests), probe (random + probes.test.ts on the unchanged code)
// No tracked file is touched; every fault has its own jest cache.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const [set, ...wanted] = process.argv.slice(2);
const { faults } = existsSync(join(here, "faults.mjs")) ? await import("./faults.mjs") : { faults: {} };
const todo = set === "probe" ? { none: [] } : Object.fromEntries(Object.entries(faults).filter(([name]) => wanted.length === 0 || wanted.includes(name)));

for (const [name, changes] of Object.entries(todo)) {
  const dir = join(here, "copies", set === "probe" ? "probe" : name);
  mkdirSync(dir, { recursive: true });
  for (const part of ["src", "test-support", "__tests__"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
  if (set === "faults" && process.env.TEST) cpSync(join(here, `${process.env.TEST}.test.ts`), join(dir, "__tests__", `${process.env.TEST}.test.ts`));
  if (set === "probe") for (const file of ["random.test.ts", "probes.test.ts"]) if (existsSync(join(here, file))) cpSync(join(here, file), join(dir, "__tests__", file));
  for (const [file, from, into] of changes) {
    const path = join(dir, "src", `${file}.ts`);
    const text = readFileSync(path, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: the place in ${file} is there ${text.split(from).length - 1} times`);
    writeFileSync(path, text.replace(from, () => into));
  }
  const config = {
    preset: "jest-expo", rootDir: app, roots: [dir], cacheDirectory: join(here, "cache", set === "probe" ? "probe" : name),
    testRegex: set === "probe" ? [`${wanted[0] ?? "(random|probes)"}\\.test\\.ts$`] : process.env.TEST ? [`/${process.env.TEST}\\.test\\.ts$`] : ["/(practice|callController|callRuntime|callScope|callLayer)[^/]*\\.test\\.tsx?$"],
    modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
    moduleNameMapper: { "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
  };
  const file = join(dir, "jest.config.json");
  writeFileSync(file, JSON.stringify(config, null, 2));
  const done = spawnSync(join(root, "node_modules/.bin/jest"), ["-c", file, "--ci", "-w", "3"], { cwd: app, encoding: "utf8", maxBuffer: 1e8 });
  const out = done.stdout + done.stderr;
  writeFileSync(join(dir, "jest.log"), out);
  if (set === "probe") { console.log(out.slice(0, 9000)); continue; }
  const failed = [...new Set(out.split("\n").filter((line) => /^\s+● /.test(line)).map((line) => line.trim().slice(2)))];
  const ran = /Tests:.*total/.exec(out)?.[0] ?? "NO TEST RAN";
  console.log(`${done.status === 0 ? "GREEN" : "red  "} ${name} | ${ran}${failed.length > 0 ? ` | ${failed.slice(0, 4).join(" ; ")}` : ""}`);
}
