// node run-faults.cjs <slice> [fault,fault]: the app's own tests of the slice (not my probes), once for each fault, in ONE jest run
// with one project for each fault; prints which files noticed it.
const { spawnSync } = require("node:child_process");
const { existsSync, mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const [slice, only] = process.argv.slice(2);
const env = { ...process.env, SLICE: slice, ...(only ? { ONLY: only } : {}) };
const run = spawnSync(join(app, "../../node_modules/.bin/jest"), ["--config", join(__dirname, "faults.config.cjs"), "--maxWorkers=6"], { cwd: app, encoding: "utf8", env, maxBuffer: 1 << 28 });
const out = `${run.stdout}\n${run.stderr}`;
mkdirSync(join(__dirname, "logs"), { recursive: true });
writeFileSync(join(__dirname, "logs", `faults-${slice}${only ? `-${only.split(",")[0]}` : ""}.log`), out);
const names = only ? only.split(",") : [`${slice}-none`, ...Object.keys(faults).filter((key) => key.startsWith(`${slice}-`))];
const lines = out.split("\n");
for (const name of names) {
  const of = (word) => [...new Set(lines.filter((line) => line.startsWith(`${word} ${name} `)).map((line) => line.split("/").at(-1).split(" ")[0]))];
  const [failed, passed] = [of("FAIL"), of("PASS")];
  const applied = name.endsWith("-none") || existsSync(join(__dirname, "applied", name)) ? "" : "NOT APPLIED ";
  console.log(`${name}: ${applied}${failed.length === 0 ? "ALL GREEN" : `red in ${failed.join(", ")}`} (${passed.length + failed.length} files)`);
}
console.log(lines.filter((line) => /^(Tests|Test Suites|Time):/.test(line)).join("\n"));
