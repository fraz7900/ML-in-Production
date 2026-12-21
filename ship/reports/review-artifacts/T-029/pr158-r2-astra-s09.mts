// From projects/yaarian/services/backend run node <this file> "$PWD/src" (Node 24).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const root = process.argv[2]!;
const { s0Violations } = await import(pathToFileURL(root + "/lock-sites.ts").href);
const sources = new Map(readdirSync(root, {recursive:true, encoding:"utf8"})
  .filter(f => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map(f => [f, readFileSync(root + "/" + f, "utf8")]));
const file = "calls/routes.ts";
const code = sources.get(file)!;
const ks = 'await shareAccountRows(db, [initial.caller, initial.callee]);';
const fu = 'const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]))!;';
const original = ks + "\n  " + fu;
assert(code.includes(original));
assert.deepEqual(s0Violations(sources), []);
const misses = [];
for (const [name, replacement] of [
  ["ordinary inversion", fu + "\n  " + ks],
  ["same inversion with extra SQL space", fu.replace("FOR UPDATE", "FOR  UPDATE") + "\n  " + ks],
  ["call row read without lock", original.replace(" FOR UPDATE", "")],
]) {
  const violations = s0Violations(new Map(sources).set(file, code.replace(original, replacement!)));
  console.log(name, violations.length);
  if (!violations.length) misses.push(name);
}
assert.deepEqual(misses, []);
