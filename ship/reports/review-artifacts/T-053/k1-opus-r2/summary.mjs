// Reads a json report and its log: per fault, whether it was loaded and which tests turned red.
import { readFileSync } from "node:fs";
const [report, log] = process.argv.slice(2);
const applied = readFileSync(log, "utf8");
const strip = (s) => s.replace(/\u001b\[[0-9;]*m/g, "");
const by = {};
for (const line of strip(applied).split("\n")) {
  const m = /^APPLIED (\S+)/.exec(line);
  if (m) by[m[1]] ??= { failed: [], passed: 0 };
}
const lines = strip(applied).split("\n").filter((l) => /^\s*FAIL\s/.test(l));
for (const l of new Set(lines)) {
  const m = /\bfault-(\S+?)\|?\s+(.*)$/.exec(l.replace(/\|/g, " "));
  if (m) (by[m[1]] ??= { failed: [], notLoaded: true }).failed.push(m[2].slice(0, 170));
}
for (const [name, r] of Object.entries(by)) console.log(`${r.failed.length ? "RED  " : "GREEN"} ${name}${r.notLoaded ? " NOT LOADED" : ""} (${r.failed.length}) ${r.failed[0] ?? ""}`);
void report;
