// From the PR worktree root, Node 24:
// git show cf959d6:projects/yaarian/services/backend/src/lock-sites.ts | node /path/to/pr119-r3fix-astra-481.mjs
// Read-only. Mutate the real /v1/blocks route in memory. Exit nonzero on a missed eager lock.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
const src = "projects/yaarian/services/backend/src";
const head = await import(resolve(src, "lock-sites.ts"));
const prior = await import("data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(
  readFileSync(0, "utf8"))));
const sources = new Map(readdirSync(src, {recursive:true, encoding:"utf8"})
  .filter(f => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map(f => [f, readFileSync(resolve(src, f), "utf8")]));
const file = "safety/routes.ts";
const original = sources.get(file);
const marker = "      deliver([me],";
const lock = "await lockAccounts(db, me, other)";
const named = "async function deferredProbeAction() { await lockAccounts(db, me, other); }\n";
const cases = [
  ["control", lock + ";", 1],
  ["template", "const url = `https://host/${other}`; " + lock + ";", 1],
  ["multiline comment", "/* deliver(\n deliver.required( */\n" + lock + ";", 1],
  ["closure first (synthetic)", "deliver(() => undefined, [" + lock + "]);", 1],
  ["named reference only (synthetic)", "deliver.required(deferredProbeAction);", 0, named],
  ["named plus eager (synthetic)", "deliver(Array.from((" + lock + ").keys()), deferredProbeAction);", 1, named],
  ["nested", "deliver(Array.from((" + lock + ").keys()), () => undefined);", 1],
  ["nested deferred", "deliver.required(async () => { deliver(Array.from((" + lock + ").keys()), () => undefined); });", 0],
  ["481 regex line", String.raw`if (!/\//.test(other)) ` + lock + ";", 1],
  ["481 regex block", String.raw`const normalized = other.replace(/\/*$/, "");` + "\n" + lock + ";", 1],
  ["482 bind", "deliver.required(function (present: boolean) { if (present) return; }.bind(null, (" + lock + ").has(me)));", 1],
  ["482 invoked factory", "deliver.required(function (present: boolean) { return () => { if (present) return; }; }((" + lock + ").has(me)));", 1],
];
console.log("real sites", [...sources].flatMap(([f,s]) => head.scanSource(f,s)).length, "violations", head.s0Violations(sources));
const missed = [];
for (const [name, body, expected, prefix = ""] of cases) {
  const edited = original.replace(marker, () => "      " + body + "\n" + marker);
  assert.notEqual(edited, original);
  const fixture = new Map(sources).set(file, prefix + edited);
  const count = scanner => scanner.s0Violations(fixture).filter(v => v.text === "POST /V1/BLOCKS" && v.rule.startsWith("S0-2 membership route reaches")).length;
  const actual = count(head);
  console.log(name, {expected, cf959d6:count(prior), head:actual});
  if (actual !== expected) missed.push(name);
}
assert.deepEqual(missed, []);
