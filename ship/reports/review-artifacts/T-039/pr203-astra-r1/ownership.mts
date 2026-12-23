// From projects/yaarian, run node --import tsx --test-name-pattern=CleanupStack ../../data/pr203-astra/ownership.mts
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
assert(process.execArgv.includes("--test-name-pattern=CleanupStack"));
const shared = new URL("../../projects/yaarian/data/s4-3a-test-scratch", import.meta.url).pathname;
let reused = false;
fs.mkdirSync = ((path,opts) => {
  if(path===shared && opts.recursive) reused=true;
  return undefined; // existing directory, as if another invocation already created it
}) as typeof fs.mkdirSync;
fs.rmSync = (path,opts) => {
  assert.ok(!(reused && path===shared && opts?.recursive),
    "attempted recursive removal of another invocation's existing scratch directory");
};
syncBuiltinESMExports();
await import("../../projects/yaarian/scripts/phone-test-cleanup.test.ts");
