// F-T-029-461. From the PR worktree root at cf959d6 on Node 24 run
// git show 7ff75cb:projects/yaarian/services/backend/src/lock-sites.ts | node /path/to/pr119-d166-astra-461.mjs
// Read-only. Compare the friend-request route in isolation from the old block false positive.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
const src = "projects/yaarian/services/backend/src";
const current = await import(resolve(src, "lock-sites.ts"));
const previous = readFileSync(0, "utf8");
const old = await import("data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(previous)));
const sources = new Map(readdirSync(src, {recursive:true, encoding:"utf8"})
  .filter(f => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map(f => [f, readFileSync(resolve(src, f), "utf8")]));
console.log("Unmodified head", [...sources].flatMap(([f,s]) => current.scanSource(f,s)).length, "sites", current.s0Violations(sources));
const original = sources.get("friends.ts");
function check(scanner, replacement) {
  const edited = original.replace("deliver([body.to],", replacement);
  assert.notEqual(edited, original);
  return scanner.s0Violations(new Map(sources).set("friends.ts", edited))
    .filter(v => v.text === "POST /V1/FRIEND-REQUESTS" && v.rule.startsWith("S0-2 membership route reaches"));
}
const expr = "(await lockAccounts(db, me, body.to)).has(body.to) ? [body.to] : []";
const before = check(current, "const targets = " + expr + ";\n      deliver(targets,");
const inline = "deliver(" + expr + ",";
const prior = check(old, inline);
const now = check(current, inline);
console.log({before, prior, now});
assert.equal(before.length, 1);
assert.equal(prior.length, 1);
// F-T-029-462. A comment using the same spelling as the D-166 test comment
// must not hide the following statement. Use the four-file fixture scope
// from lock-sites.round2-astra.test.ts to exclude the unrelated #120 path.
const subset = new Map(["db.ts","friends.ts","safety/routes.ts","rooms/media.ts"].map(f => [f, sources.get(f)]));
function block(scanner, comment) {
  const route = subset.get("safety/routes.ts");
  const edited = route.replace("      deliver([me]", comment + "\n      await lockAccounts(db, me, other);\n      deliver([me]");
  assert.notEqual(edited, route);
  return scanner.s0Violations(new Map(subset).set("safety/routes.ts",edited))
    .filter(v => v.text === "POST /V1/BLOCKS" && v.rule.startsWith("S0-2 membership route reaches"));
}
const comment = "      // deliver( registers work for later";
assert.equal(block(current, "").length, 1);
assert.equal(block(old, comment).length, 1);
assert.deepEqual({recipient: now.length, afterComment: block(current, comment).length},
  {recipient: 1, afterComment: 1}, "Both locks run inside membership transactions");
