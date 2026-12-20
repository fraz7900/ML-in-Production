// T-022 fix pass 5 Opus check (D-098): proposed failing tests for F-T-022-1001 and F-T-022-1002.
// Copy to projects/yaarian/scripts/ and run: node --test scripts/fix5-opus-1001.test.mjs  (no network, no pnpm needed).
// F-T-022-1001: a comment AFTER the `packages:` key (or trailing space, a CR, or a quoted key) in the FIRST lockfile document
// ends that section for the strict parser AND the header count, so pnpm's own 18 packageManagerDependencies entries drop
// out of the signature check with "1136 of 1136" (pnpm ls does not list them, so the cross-check cannot see it).
// F-T-022-1002: the intent of the test deleted in c175e2b ("a '#' inside a line is not a comment line") with a VALID
// integrity, so the property stays covered.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { lockEntriesByDocument, lockHeaderCount } from "./verify-lock-signatures.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const lockText = readFileSync(`${root}pnpm-lock.yaml`, "utf8");
const split = lockText.indexOf("\n---\n");
const inDoc1 = (fn) => fn(lockText.slice(0, split)) + lockText.slice(split);
const doc1Count = lockEntriesByDocument(lockText).flat().length - lockEntriesByDocument(lockText).at(-1).length;

const HIDING = {
  "comment after the packages: key": inDoc1((t) => t.replace(/^packages:$/m, "packages: # reviewed")),
  "trailing space after packages:": inDoc1((t) => t.replace(/^packages:$/m, "packages: ")),
  "CR after packages:": inDoc1((t) => t.replace(/^packages:$/m, "packages:\r")),
  "quoted packages key": inDoc1((t) => t.replace(/^packages:$/m, "'packages':")),
};

for (const [name, text] of Object.entries(HIDING)) {
  test(`F-T-022-1001: ${name} in the first document never drops pnpm's own entries silently`, () => {
    assert.ok(text !== lockText, "the mutation did not apply");
    let entries;
    let headers;
    try {
      entries = lockEntriesByDocument(text).flat();
      headers = lockHeaderCount(text);
    } catch (error) {
      assert.match(error.message, /^lockfile line \d+/);
      return;
    }
    assert.equal(entries.length, doc1Count + lockEntriesByDocument(lockText).at(-1).length, `parsed ${entries.length}, headers ${headers}`);
  });
}

test("F-T-022-1002: a '#' inside a line (not at its start) is not a comment line", () => {
  assert.doesNotThrow(() =>
    lockEntriesByDocument("packages:\n\n  zod@4.6.7:\n    resolution: {integrity: sha512-BC==}\n    deprecated: see https://example.invalid/#a\n"),
  );
});
