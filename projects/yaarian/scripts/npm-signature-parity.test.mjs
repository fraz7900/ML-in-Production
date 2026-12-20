// F-T-022-406: the parity gate compares explicit baseline counts (audited, signed and attested copies, distinct
// installed versions) and the attested set, not only the deduplicated attested set. Run with:
// node --test scripts/npm-signature-parity.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXPECTED, NPM_BASELINE, evaluateParity, installedNotLocked } from "./npm-signature-parity.mjs";

const GOOD = {
  auditedCopies: EXPECTED.auditedCopies,
  signatureCopies: EXPECTED.signatureCopies,
  attestedCopies: EXPECTED.attestedCopies,
  attestedUniqueCount: EXPECTED.attestedUniqueCount,
  attestedSha256: EXPECTED.attestedSha256,
  installedDistinct: EXPECTED.installedDistinct,
  invalid: 0,
  missing: 0,
};

test("the observed baseline passes", () => {
  assert.deepEqual(evaluateParity(GOOD), []);
});

test("a lower audited count is a failure (the reviewer's 1112 example)", () => {
  const problems = evaluateParity({ ...GOOD, auditedCopies: 1112, signatureCopies: 1112 });
  assert.equal(problems.length, 2);
  assert.match(problems.join("\n"), /audited copies is 1112, expected 1120/);
});

test("a lower attested copy count is a failure", () => {
  assert.match(evaluateParity({ ...GOOD, attestedCopies: 318 }).join("\n"), /attested copies is 318, expected 323/);
});

test("fewer distinct installed versions is a failure", () => {
  assert.match(evaluateParity({ ...GOOD, installedDistinct: 1030 }).join("\n"), /distinct installed/);
});

test("any invalid or missing signature is a failure", () => {
  assert.equal(evaluateParity({ ...GOOD, invalid: 1 }).length, 1);
  assert.equal(evaluateParity({ ...GOOD, missing: 2 }).length, 1);
});

test("a different attested set is a failure even when the count is the same", () => {
  assert.match(evaluateParity({ ...GOOD, attestedSha256: "0".repeat(64) }).join("\n"), /attested set/);
});

test("the npm baseline and the pnpm expectations differ only as documented", () => {
  assert.deepEqual(NPM_BASELINE, { auditedCopies: 1350, signatureCopies: 1350, attestedCopies: 370, attestedUniqueCount: 306 });
  // D-048: npm hoisted react@19.3.1 at the root; pnpm keeps only the apps' react 19.3.0.
  assert.equal(EXPECTED.attestedUniqueCount, NPM_BASELINE.attestedUniqueCount - 1);
  // copy counts depend on the layout (npm nests duplicates, pnpm's hoisted tree places fewer copies).
  assert.ok(EXPECTED.auditedCopies < NPM_BASELINE.auditedCopies);
});

test("an installed name@version that the project lock does not list is reported (the set, not the count; F-T-022-502)", () => {
  const entries = [{ name: "a", version: "1.0.0" }, { name: "@s/b", version: "2.0.0" }];
  assert.deepEqual(installedNotLocked(["a@1.0.0", "a@1.0.0", "@s/b@2.0.0"], entries), []);
  assert.deepEqual(installedNotLocked(["a@1.0.0", "evil@9.9.9", "a@1.0.1"], entries), ["a@1.0.1", "evil@9.9.9"]);
});
