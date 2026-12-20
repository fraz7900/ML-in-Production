// Failing test proposed by the T-022 fix-pass-4 Opus check (F-T-022-901), copied from
// ship/reports/review-artifacts/T-022/fix4-opus-901-902.test.mjs. Only the F-T-022-902 test is left out: D-098 puts it
// out of scope (the user's own global pnpm config is outside the repository trust boundary). The 901 test is unedited.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { lockEntriesByDocument, lockHeaderCount } from "./verify-lock-signatures.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const lockText = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");

test("F-T-022-901: a column-0 YAML comment in a packages section is rejected, never silently shrinks coverage", () => {
  const mutated = lockText.replace("\n  fsevents@2.3.3:\n", "\n# reviewed\n  fsevents@2.3.3:\n");
  let entries;
  try {
    entries = lockEntriesByDocument(mutated).flat();
  } catch (error) {
    assert.match(error.message, /^lockfile line \d+/);
    return;
  }
  // If it does not throw, coverage must still be complete and fsevents must still be verified.
  assert.equal(entries.length, lockEntriesByDocument(lockText).flat().length, `parsed ${entries.length}, headers ${lockHeaderCount(mutated)}`);
  assert.ok(entries.some((e) => e.name === "fsevents"), "fsevents@2.3.3 dropped out of the signature check");
});
