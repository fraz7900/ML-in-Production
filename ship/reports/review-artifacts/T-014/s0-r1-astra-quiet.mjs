// From repo root, Node 24. T-014 B, design lines 160-164 and 181-184.
// Run the real mobile planning function with a local stand-in for schema validation.
// All times are distinct valid minutes. Only the server's revision check is modeled.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
const source = readFileSync("projects/yaarian/apps/mobile/src/viewmodel/quietHours.ts", "utf8");
const body = stripTypeScriptTypes(source.slice(source.indexOf("const MINUTES_PER_DAY")))
  .replaceAll("export ", "");
const plan = Function("QuietHours", body + "\nreturn planQuietResync;")({
  safeParse(data) {
    for (const n of Object.values(data)) assert.ok(Number.isInteger(n) && n >= 0 && n < 1440);
    assert.notEqual(data.startUtcMinute, data.endUtcMinute);
    return {success:true, data};
  }
});
const X = {startUtcMinute:1200, endUtcMinute:360};
const memory = {accountId:1, startLocalMinute:1200, endLocalMinute:360, confirmedUtc:X};
let revision = 7, window = X;
function put(expected, value) {
  if (expected !== revision) return 412;
  if (JSON.stringify(value) !== JSON.stringify(window)) { window = value; revision++; }
  return 200;
}
// A shifts by one hour. B stays at offset zero, disables and explicitly
// sets 20:00-06:00 anew. Both updates are missed by A.
const pending = plan(memory, 1, window, 60);
assert.equal(pending.action, "upload");
assert.equal(put(7, null), 200);
assert.equal(put(8, X), 200);
assert.equal(put(7, pending.quietHours), 412);
// Fresh GET r9. The remembered UTC values match, so the prescribed re-plan uploads.
const retry = plan(memory, 1, window, 60);
if (retry.action === "upload") assert.equal(put(revision, retry.quietHours), 200);
console.log({revision, window, repair:retry.action});
assert.deepEqual(window, X, "background repair silently replaced the other device's new window");
