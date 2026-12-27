// Review only: node sweep.mjs <out name> <own|probe> <path regex> <part> <parts> [keys...]; one fault after another, each proven by its marks.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../../projects/yaarian/apps/mobile");
const [name, side, pattern, part, parts, ...only] = process.argv.slice(2);
const FAULTS = createRequire(import.meta.url)("./faults.js");
for (const [key, one] of Object.entries(FAULTS)) for (const item of [one].flat()) {
  const n = readFileSync(path.join(app, "src", item.file), "utf8").split(item.from).length - 1;
  if (n !== 1) console.log(`BAD ${key}: ${n} places`);
}
if (pattern === "check") process.exit(0);
const keys = (only.length > 0 ? only : Object.keys(FAULTS)).filter((_, i) => i % Number(parts) === Number(part));
const marks = path.join(here, "marks.txt");
const count = (key, what) => (existsSync(marks) ? readFileSync(marks, "utf8").split("\n").filter((line) => line === `${what} ${key}` || line.startsWith(`${what} ${key} in`)).length : 0);
const rows = [];
for (const key of keys) {
  const before = [count(key, "put"), count(key, "ran")];
  const args = ["--config", path.join(here, "jest.config.js"), "--runInBand", "--no-cache", "--clearMocks", "--forceExit", "--bail=1","--testTimeout=20000", `--testPathPatterns=${pattern}`];
  const done = spawnSync(path.resolve(app, "../../node_modules/.bin/jest"), args, { cwd: app, encoding: "utf8", env: { ...process.env, FAULT: key, APPSIDE: side === "own" ? "1" : "0" }, maxBuffer: 1 << 28 });
  const all = `${done.stdout}\n${done.stderr}`;
  const red = [...new Set(all.split("\n").filter((line) => /^\s*● /.test(line) && !/Console/.test(line)).map((line) => line.trim().slice(2, 120)))];
  const total = /Tests: .*/.exec(all)?.[0] ?? `NO TOTAL ${all.slice(-300)}`;
  rows.push(`${done.status === 0 ? "SURVIVES" : "killed  "} ${key} put+${count(key, "put") - before[0]} ran+${count(key, "ran") - before[1]} ${total}${red.length > 0 ? ` :: ${red.slice(0, 2).join(" | ")}` : ""}`);
  writeFileSync(path.join(here, `sweep-${name}-${part}.txt`), rows.join("\n"));
}
console.log(rows.join("\n"));
