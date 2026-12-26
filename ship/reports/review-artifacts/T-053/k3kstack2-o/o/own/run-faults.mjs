// One vitest run per fault, one worker, file cache off, stops at the first red test.
// node own/run-faults.mjs <out> <near|wide> <name | @prefix | all | green:<out>...>
// near: the tests closest to the line. wide: every other test of the staff command, for the faults that stayed green.
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { FAULTS } from "./faults.mjs";
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../../../projects/yaarian/services/backend", import.meta.url).pathname;
const [out, stage, ...wanted] = process.argv.slice(2);
mkdirSync(`${HERE}flogs`, { recursive: true });
const S = (...names) => names.map((name) => `src/staff/${name}.test.ts`);
const K3I = S("k3i-repro", "k3i-missing", "k3c2-codes");
const K3H = S("k3h-repro", "k3h-missing", "k3e-repro", "k3d2-points", "truth");
const K3J = S("k3j-repro", "k3j-missing", "bio");
const ALL = readdirSync(`${BACKEND}/src/staff`).filter((f) => f.endsWith(".test.ts")).map((f) => `src/staff/${f}`)
  .filter((f) => !S("store-migration", "clean-text").includes(f));
const near = (name) => {
  const file = FAULTS[name].edits[0][0];
  if (name.startsWith("old:b1:")) return [...FAULTS[name].tests, "src/bio-opener-missing.test.ts"];
  if (name.startsWith("old:")) return [...new Set([...FAULTS[name].tests, ...K3H, ...K3J, ...(name.startsWith("old:c2") ? K3I : [])])];
  if (/terminal|main/.test(file)) return S("k3i-terminal", "main", "k3h-missing", "rest");
  if (file.startsWith("auth/")) return [...S("k3h-missing", "codes", "k3c1b"), "src/auth/replace", "src/auth/invit"];
  if (/^staff\/codes/.test(file)) return [...K3I, ...S("codes", "k3c1b", "k3h-missing")];
  if (/empty|bio/.test(name)) return K3J;
  if (/^(sticky|m-|idle-not-set-(close|preserve|bar|lift)|preserve|close-|throw|unsure-tr|running|state-|unsure-no|narrow-(after-word$|before|report|bars)|own-line|in-force|live-pair)/.test(name)) return K3H;
  return K3I;
};
// A test that never loads the changed file cannot notice the fault: only menu.ts and main.ts load menu.ts, and so on.
const REACH = { "staff/menu.ts": /menu\.js|main\.ts/, "staff/decisions.ts": /decisions\.js|menu\.js|main\.ts/, "staff/main.ts": /main\.ts/,
  "staff/terminal.ts": /terminal\.js|main\.ts/, "staff/report.ts": /report\.js|menu\.js|main\.ts/ };
const wide = (name) => ALL.filter((f) => !near(name).includes(f)
  && (REACH[FAULTS[name].edits[0][0]] ?? /./).test(readFileSync(`${BACKEND}/${f}`, "utf8")));
const SRC = `${BACKEND}/src/`;
const fits = (f) => f.edits.every(([file, from]) => readFileSync(`${SRC}${file}`, "utf8").split(from).length === 2);
const results = (file) => existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")) : [];
const names = wanted.flatMap((w) => w === "all" ? Object.keys(FAULTS).filter((n) => !n.startsWith("old:") && n !== "say-closing-error")
  : w.startsWith("@") ? Object.keys(FAULTS).filter((n) => n.startsWith(w.slice(1)))
    : w.startsWith("green:") ? results(`${HERE}${w.slice(6)}.tsv`).filter((r) => r[1] === "GREEN").map((r) => r[0]) : [w]);
const table = `${HERE}${out}.tsv`;
const have = new Set(results(table).map((r) => r[0]));
const until = Date.now() + 6_300_000;
for (const name of names) {
  if (have.has(name) || !fits(FAULTS[name])) continue;
  if (Date.now() > until) { console.log("time is over, run again"); break; }
  const log = `${HERE}flogs/${name.replaceAll(":", "_")}.${stage}.log`;
  const childLog = `${log}.child`;
  writeFileSync(`${HERE}fault-now.json`, JSON.stringify({ name, log: childLog }));
  const fd = openSync(log, "w");
  const started = Date.now();
  const { status } = spawnSync(`${BACKEND}/../../node_modules/.bin/vitest`, ["run", "--config", `${HERE}vitest.config.mjs`,
    "--configLoader", "native", "--maxWorkers=1", "--no-file-parallelism", "--bail=1", ...(stage === "near" ? near(name) : wide(name))],
  { cwd: BACKEND, stdio: ["ignore", fd, fd], timeout: 1_200_000,
    env: { ...process.env, FAULT: name, PATH: `${HERE}bin:${process.env.PATH}`, NO_COLOR: "1",
      TMPDIR: `${HERE}../tmp`, VITEST_FS_MODULE_CACHE: "false", YAARIAN_TEST_DATABASE: "yaarian_k3ro_test" } });
  closeSync(fd);
  const text = readFileSync(log, "utf8");
  const child = existsSync(childLog) ? readFileSync(childLog, "utf8") : "";
  const applied = [text.includes(`APPLIED ${name} `) && "applied", child.includes("CHILD-APPLIED") && "child-applied",
    child.includes("DOES-NOT-FIT") && "CHILD-UNFIT"].filter(Boolean).join("+") || "NOT-APPLIED";
  const red = /^ FAIL .*$/m.exec(text)?.[0].trim().slice(5, 190) ?? "";
  const passed = /Tests  .*$/m.exec(text)?.[0].trim() ?? "";
  appendFileSync(table, [name, status === 0 ? "GREEN" : red ? "RED" : `EXIT-${status}`, applied,
    Math.round((Date.now() - started) / 1000), passed, red].join("\t") + "\n");
}
writeFileSync(`${HERE}fault-now.json`, JSON.stringify({ name: "none", log: `${HERE}flogs/none.child` }));
console.log("done", results(table).length);
