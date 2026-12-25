// Copies the app's source and tests into this folder, puts one fault in each copy, and runs them all in ONE jest run (three
// workers) with a project and a cache folder for each copy.
// node run.mjs probe <file[@firstSeed]> ...   random@1501 random1@1 probes ..., on the unchanged code
// node run.mjs faults [prefix or name ...]    the slices' own tests against each fault
// No tracked file is touched. (After the runner of the reviews before this one.)
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { faults } from "./faults.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../projects/yaarian");
const app = join(root, "apps/mobile");
const [set, ...wanted] = process.argv.slice(2);
/** The tests that can see a fault of each file; the whole of `practice*` took four times as long and shows no more. */
const TESTS = { o: "practice(Card|AnswerJoin|OwnAndName|Texts)", m: "practice(Answer|Meeting|OwnAndName|Scope)", r: "practice(Answer|Meeting|OwnAndName|Scope)", c: "practice(Card|Answer(Join|Runtime|Holds|Open)|OwnAndName|Meeting|Texts)" };

function copyOf(name) {
  const dir = join(here, "copies", name);
  mkdirSync(dir, { recursive: true });
  for (const part of ["src", "test-support", "__tests__"]) cpSync(join(app, part), join(dir, part), { recursive: true, force: true });
  return dir;
}
const project = (name, dir, testRegex) => ({
  displayName: name, preset: "jest-expo", rootDir: app, roots: [dir], cacheDirectory: join(here, "cache", name), testRegex: [testRegex],
  modulePaths: [join(app, "node_modules"), join(root, "node_modules")],
  moduleNameMapper: { "^@yaarian/shared$": join(root, "packages/shared/dist/index.js") },
});

const projects = set === "probe"
  ? [(() => {
    const dir = copyOf("probe");
    const files = wanted.map((one) => {
      const [file, seed] = one.split("@");
      const name = seed === undefined ? file : `${file}-${seed}`;
      const text = readFileSync(join(here, `${file}.test.ts`), "utf8");
      writeFileSync(join(dir, "__tests__", `${name}.test.ts`), seed === undefined ? text : text.replace("process.env.SEED ?? 1", `"${seed}"`));
      return name;
    });
    return project("probe", dir, `/(${files.join("|")})\\.test\\.ts$`);
  })()]
  : Object.entries(faults).filter(([name]) => wanted.length === 0 || wanted.some((one) => name === one || name.startsWith(`${one}-`))).map(([name, changes]) => {
    const dir = copyOf(name);
    for (const [file, from, into] of changes) {
      const ts = join(dir, "src", `${file}.ts`);
      const path = existsSync(ts) ? ts : `${ts}x`;
      const text = readFileSync(path, "utf8");
      if (text.split(from).length !== 2) throw new Error(`${name}: the place in ${file} is there ${text.split(from).length - 1} times`);
      writeFileSync(path, text.replace(from, () => into));
    }
    if (name[0] === "f") cpSync(join(here, "probes.test.ts"), join(dir, "__tests__", "probes.test.ts")); // a trial of a repair
    return project(name, dir, `/${name[0] === "f" ? "(practice|probes)" : TESTS[name[0]]}[^/]*\\.test\\.tsx?$`);
  });

const label = [set, ...wanted].join("_").replace(/[^\w@-]/g, "");
const file = join(here, "copies", `${label}.config.json`);
const result = join(here, "copies", `${label}.result.json`);
writeFileSync(file, JSON.stringify({ rootDir: app, projects }, null, 2));
const done = spawnSync(join(root, "node_modules/.bin/jest"), ["-c", file, "--ci", "-w", "3", "--json", "--outputFile", result], { cwd: app, encoding: "utf8", maxBuffer: 1e9 });
writeFileSync(join(here, "copies", `${label}.log`), done.stdout + done.stderr);
if (set === "probe") {
  console.log(done.stdout.replace(/\{"numFailedTestSuites[^]*$/, "").slice(0, 6000));
  console.log(done.stderr.slice(0, 9000));
} else {
  const { testResults } = JSON.parse(readFileSync(result, "utf8"));
  for (const { displayName: name } of projects) {
    const mine = testResults.filter((one) => one.name.includes(`/copies/${name}/`));
    const failed = mine.flatMap((one) => one.assertionResults.filter((test) => test.status === "failed").map((test) => test.fullName));
    const ran = mine.reduce((sum, one) => sum + one.assertionResults.length, 0);
    const broken = mine.filter((one) => one.assertionResults.length === 0).length;
    const word = ran === 0 || broken > 0 ? "BROKEN" : failed.length === 0 ? "GREEN" : "red  ";
    console.log(`${word} ${name} | ${failed.length} of ${ran} in ${mine.length} files${failed.length > 0 ? ` | ${failed.slice(0, 2).join(" ; ").slice(0, 200)}` : ""}`);
  }
}
