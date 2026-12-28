// Copies packages/shared/src once per fault into this folder, plants the fault there, and runs vitest once over all copies.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = resolve(here, "../../projects/yaarian");
const source = join(yaarian, "packages/shared/src");
if (!existsSync(join(here, "node_modules"))) symlinkSync(join(yaarian, "node_modules"), join(here, "node_modules"));

const KEY = 'z.string().regex(/^[A-Za-z0-9_-]{22}$/, "must be an upload key: 22 base64url chars")';
const ID = 'opaqueId("fil")';
const faults = {
  "00-none": ["files.ts", ID, ID],
  "01-key-trimmed": ["files.ts", "z.string().regex(/^[A", "z.string().trim().regex(/^[A"],
  "02-key-coerced": ["files.ts", "z.string().regex(/^[A", "z.coerce.string().regex(/^[A"],
  "03-key-any-letter": ["files.ts", "/^[A-Za-z0-9_-]{22}$/", "/^[\\p{L}0-9_-]{22}$/u"],
  "04-key-no-dash": ["files.ts", "/^[A-Za-z0-9_-]{22}$/", "/^[A-Za-z0-9_]{22}$/"],
  "05-key-no-underscore": ["files.ts", "/^[A-Za-z0-9_-]{22}$/", "/^[A-Za-z0-9-]{22}$/"],
  "06-key-optional": ["files.ts", KEY, `${KEY}.optional()`],
  "07-key-lowercased": ["files.ts", KEY, `${KEY}.toLowerCase()`],
  "08-header-other-name": ["files.ts", '"yaarian-upload-key"', '"upload-key"'],
  "09-not-exported": ["index.ts", 'export * from "./files.js";\n', ""],
  "10-id-only-prefix": ["files.ts", ID, "z.string().regex(/^fil_/)"],
  "11-id-any-length": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]+$/)"],
  "12-id-no-end": ["files.ts", ID, "z.string().regex(/^fil_[A-Za-z0-9_-]{22,64}/)"],
  "14-every-id-no-end": ["common.ts", "${MAX_RANDOM_CHARS}}$`", "${MAX_RANDOM_CHARS}}`"],
  "15-every-id-short": ["common.ts", "const MIN_RANDOM_CHARS = 22;", "const MIN_RANDOM_CHARS = 4;"],
  "13-key-or-id":["files.ts", "/^[A-Za-z0-9_-]{22}$/", "/^(fil_)?[A-Za-z0-9_-]{22}$/"],
};

const root = join(here, "copies");
for (const [name, [file, from, to]] of Object.entries(faults)) {
  const target = join(root, name);
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
  const text = readFileSync(join(source, file), "utf8");
  if (text.split(from).length !== 2) throw new Error(`${name}: the place to change was not found exactly once`);
  writeFileSync(join(target, file), text.replace(from, () => to));
}
writeFileSync(join(here, "vitest.config.mjs"), "export default { test: { include: ['copies/**/*.test.ts'] } };\n");
const out = join(here, "faults-report.json");
const run = spawnSync(process.execPath, [join(yaarian, "node_modules/vitest/vitest.mjs"), "run", "--no-fsModuleCache", "--root", here,
  "--maxWorkers=4", "--reporter=json", `--outputFile=${out}`], { encoding: "utf8" });
if (!existsSync(out)) throw new Error(run.stdout + run.stderr);
const report = JSON.parse(readFileSync(out, "utf8"));
for (const name of Object.keys(faults)) {
  const suites = report.testResults.filter((suite) => suite.name.includes(`/copies/${name}/`));
  const red = suites.flatMap((suite) => suite.assertionResults.filter((test) => test.status === "failed").map((test) => test.title));
  const broken = suites.filter((suite) => suite.status === "failed" && suite.assertionResults.length === 0).length;
  console.log(`${name}: ${suites.length} files, ${red.length + broken ? "RED" : "GREEN"} ${JSON.stringify(red)}${broken ? ` ${broken} files did not load` : ""}`);
}
