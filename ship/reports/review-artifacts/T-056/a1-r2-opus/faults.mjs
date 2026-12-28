// Copies packages/shared/src at the head once per fault into this folder, plants the fault there, and runs vitest once over all
// copies. Every fault is planted twice: with files.test.ts of the head ("new") and with that of cda2c021 ("old").
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = resolve(here, "../../projects/yaarian");
const source = join(yaarian, "packages/shared/src");
if (!existsSync(join(here, "node_modules"))) symlinkSync(join(yaarian, "node_modules"), join(here, "node_modules"));

const git = spawnSync("git", ["show", "cda2c02115d9050ca69e2967e2373357bd0992cf:projects/yaarian/packages/shared/src/files.test.ts"],
  { cwd: resolve(here, "../.."), encoding: "utf8" });
if (git.status !== 0) throw new Error(git.stderr);
const oldTest = git.stdout;

const ID = 'opaqueId("fil")';
const faults = {
  "00-none": ["files.ts", ID, ID],
  "01-only-prefix": ["files.ts", ID, "z.string().regex(/^fil_/)"],
  "02-any-length": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]+$/)"],
  "03-no-end": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,64}/)"],
  "04-every-id-no-end": ["common.ts", "${MAX_RANDOM_CHARS}}$`", "${MAX_RANDOM_CHARS}}`"],
  "05-no-upper-limit": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,}$/)"],
  "06-limit-65": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,65}$/)"],
  "07-from-21": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{21,64}$/)"],
  "08-line-mode": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,64}$/m)"],
  "09-any-case": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,64}$/i)"],
  "10-trimmed": ["files.ts", ID, "z.string().trim().regex(/^fil_[A-Za-z0-9_-]{22,64}$/)"],
  "11-no-start": ["files.ts", ID, "z.string().regex(/fil_[A-Za-z0-9_-]{22,64}$/)"],
  "12-any-visible-letter": ["files.ts", ID, "z.string().regex(/^fil_\\S{22,64}$/)"],
  "13-dot-allowed": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_.-]{22,64}$/)"],
  "14-plain-base64": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_+=-]{22,64}$/)"],
  "15-only-22": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22}$/)"],
};

const root = join(here, "copies");
for (const [name, [file, from, to]] of Object.entries(faults)) {
  for (const age of ["new", "old"]) {
    const target = join(root, `${name}-${age}`);
    mkdirSync(target, { recursive: true });
    cpSync(source, target, { recursive: true });
    if (age === "old") writeFileSync(join(target, "files.test.ts"), oldTest);
    const text = readFileSync(join(source, file), "utf8");
    if (text.split(from).length !== 2) throw new Error(`${name}: the place to change was not found exactly once`);
    writeFileSync(join(target, file), text.replace(from, () => to));
  }
}
writeFileSync(join(here, "vitest.config.mjs"), "export default { test: { include: ['copies/**/*.test.ts'] } };\n");
const out = join(here, "faults-report.json");
const run = spawnSync(process.execPath, [join(yaarian, "node_modules/vitest/vitest.mjs"), "run", "--no-fsModuleCache", "--root", here,
  "--maxWorkers=4", "--reporter=json", `--outputFile=${out}`], { encoding: "utf8", maxBuffer: 1 << 28 });
if (!existsSync(out)) throw new Error(run.stdout + run.stderr);
const report = JSON.parse(readFileSync(out, "utf8"));
for (const name of Object.keys(faults)) {
  for (const age of ["old", "new"]) {
    const suites = report.testResults.filter((suite) => suite.name.includes(`/copies/${name}-${age}/`));
    const tests = suites.flatMap((suite) => suite.assertionResults);
    const red = tests.filter((test) => test.status === "failed").map((test) => `${test.title}: ${test.failureMessages[0].split("\n")[0]}`);
    const broken = suites.filter((suite) => suite.status === "failed" && suite.assertionResults.length === 0).length;
    console.log(`${name} ${age}: ${suites.length} files, ${tests.length} tests, ${red.length + broken ? "RED" : "GREEN"} ${JSON.stringify(red)}${broken ? ` ${broken} files did not load` : ""}`);
  }
}
