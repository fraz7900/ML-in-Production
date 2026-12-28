// Which wider letters of an id does the package notice? Each fault once with the head's test and once with three more wrong ids.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yaarian = resolve(here, "../../projects/yaarian");
const source = join(yaarian, "packages/shared/src");
const change = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`not found exactly once: ${from}`);
  return text.replace(from, () => to);
};
const LETTERS = 'const BASE64URL = "[A-Za-z0-9_-]";';
const faults = {
  none: ["common.ts", LETTERS, LETTERS],
  "every-id-dot": ["common.ts", LETTERS, 'const BASE64URL = "[A-Za-z0-9_.-]";'],
  "every-id-plain-base64": ["common.ts", LETTERS, 'const BASE64URL = "[A-Za-z0-9_+=-]";'],
  "file-id-dot": ["files.ts", 'opaqueId("fil")', "z.string().regex(/^fil_[A-Za-z0-9_.-]{22,64}$/)"],
  "file-id-plain-base64": ["files.ts", 'opaqueId("fil")', "z.string().regex(/^fil_[A-Za-z0-9_+=-]{22,64}$/)"],
};
const root = join(here, "letters");
for (const [name, [file, from, to]] of Object.entries(faults)) {
  for (const kind of ["head", "more"]) {
    const target = join(root, `${name}-${kind}`);
    mkdirSync(target, { recursive: true });
    cpSync(source, target, { recursive: true });
    writeFileSync(join(target, file), change(readFileSync(join(source, file), "utf8"), from, to));
    if (kind === "more") {
      const test = readFileSync(join(source, "files.test.ts"), "utf8");
      writeFileSync(join(target, "files.test.ts"), change(test, "`Fil_${key}`,", "`Fil_${key}`, `fil_${key}.`, `fil_${key}+`, `fil_${key}=`,"));
    }
  }
}
writeFileSync(join(here, "letters.config.mjs"), "export default { test: { include: ['letters/**/*.test.ts'] } };\n");
const out = join(here, "letters-report.json");
const run = spawnSync(process.execPath, [join(yaarian, "node_modules/vitest/vitest.mjs"), "run", "--no-fsModuleCache", "--root", here,
  "--config", join(here, "letters.config.mjs"), "--maxWorkers=4", "--reporter=json", `--outputFile=${out}`], { encoding: "utf8", maxBuffer: 1 << 28 });
if (!existsSync(out)) throw new Error(run.stdout + run.stderr);
const report = JSON.parse(readFileSync(out, "utf8"));
for (const name of Object.keys(faults)) {
  for (const kind of ["head", "more"]) {
    const suites = report.testResults.filter((suite) => suite.name.includes(`/letters/${name}-${kind}/`));
    const tests = suites.flatMap((suite) => suite.assertionResults);
    const red = tests.filter((test) => test.status === "failed").map((test) => `${test.title}: ${test.failureMessages[0].split("\n")[0]}`);
    console.log(`${name} ${kind}: ${tests.length} tests, ${red.length || suites.some((s) => s.status === "failed") ? "RED" : "GREEN"} ${JSON.stringify(red)}`);
  }
}
