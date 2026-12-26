// Review only: node sweep.mjs <out name> <path regex> <part> <parts> [keys...]; one fault after another, each proven by its mark.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, pattern, part, parts, ...only] = process.argv.slice(2);
const FAULTS = createRequire(import.meta.url)("./faults.js");
for (const [key, one] of Object.entries(FAULTS)) for (const item of [one].flat()) {
  const n = readFileSync(path.join(app, "src", item.file), "utf8").split(item.from).length - 1;
  if (n !== 1) console.log(`BAD ${key}: ${n} places`);
}
const keys = (only.length > 0 ? only : Object.keys(FAULTS)).filter((_, i) => i % Number(parts) === Number(part));
const marks = path.join(here, "marks.txt");
const count = (key) => (existsSync(marks) ? readFileSync(marks, "utf8").split("\n").filter((line) => line.startsWith(`fault ${key} put in`)).length : 0);
const rows = [];
for (const key of keys) {
  const before = count(key);
  const args = ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--forceExit", "--testTimeout=60000", `--testPathPatterns=${pattern}`];
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), args, { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: key, APPSIDE: "1" }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  const red = [...new Set(all.split("\n").filter((line) => /^\s*●.*›|^\s*● /.test(line) && !/Console/.test(line)).map((line) => line.trim().slice(2, 110)))];
  const total = /Tests: .*/.exec(all)?.[0] ?? "NO TOTAL";
  rows.push(`${done.status === 0 ? "SURVIVES" : "killed  "} ${key} mark+${count(key) - before} ${total}${red.length > 0 ? ` :: ${red.slice(0, 3).join(" | ")}` : ""}`);
  writeFileSync(path.join(here, `sweep-${name}-${part}.txt`), rows.join("\n"));
}
console.log(rows.join("\n"));
