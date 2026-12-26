// Review only: node data/last5-O/faults.mjs <log name> <faults,comma> <test regex>
// One worker, one process for every 4 faults (memory); each fault is proven by its "put in" line.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const PER_PROCESS = Number(process.env.PER ?? 4);
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, list, tests] = process.argv.slice(2);
const faults = list.split(",");
const groups = Array.from({ length: Math.ceil(faults.length / PER_PROCESS) }, (_, i) => faults.slice(i * PER_PROCESS, (i + 1) * PER_PROCESS));
const started = Date.now();
const logs = groups.map((group) => {
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), ["--config", path.join(here, "app-last-q/many5.config.js"), "--runInBand", "--forceExit"], { cwd: app, encoding: "utf8", env: { ...process.env, FAULTS: group.join(","), TESTS: tests, APPSIDE: "1" }, maxBuffer: 1 << 29 });
  const all = `${done.stdout}\n${done.stderr}`;
  const put = new Set([...all.matchAll(/^fault (\S+) put in/gm)].map((m) => m[1]));
  console.log(all.split("\n").filter((line) => /^(NOT NOTICED|noticed)/.test(line) || /^ {6}\S.*(>|DOES NOT RUN|more$)/.test(line)).map((l) => l.slice(0, 150)).join("\n"));
  const missing = group.filter((f) => !put.has(f));
  if (missing.length > 0 || done.status === null) console.log(`!! never put in: ${missing.join(" ")} exit ${done.status}`);
  return all;
});
writeFileSync(path.join(here, `faults-${name}.txt`), logs.join("\n=====\n"));
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
