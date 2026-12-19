// F-T-022-403: the age-floor exceptions are exactly the human-approved set (D-045, D-048, D-051), not "any locked
// version". Run with: node --test scripts/pnpm-guard-approved.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { APPROVED_EXCLUDES_SHA256, checkApprovedExcludes, loadApprovedExcludes, sha256OfLines } from "./pnpm-guard-exclude.mjs";

const APPROVED = ["@babel/core@7.29.20", "metro@0.88.2", "ws@8.23.3"];

test("a subset of the approved list passes, including the empty list", () => {
  assert.deepEqual(checkApprovedExcludes(["ws@8.23.3"], APPROVED), []);
  assert.deepEqual(checkApprovedExcludes([], APPROVED), []);
});

test("an entry that is locked but not approved is rejected", () => {
  const problems = checkApprovedExcludes([...APPROVED, "zod@4.6.7"], APPROVED);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /zod@4\.6\.7 is not in the approved/);
});

test("a duplicate entry is rejected", () => {
  const problems = checkApprovedExcludes(["ws@8.23.3", "ws@8.23.3"], APPROVED);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /duplicate/i);
});

test("the committed approved list is the 169 entries of D-051 and matches its pinned digest", () => {
  const approved = loadApprovedExcludes();
  assert.equal(approved.length, 169);
  assert.equal(new Set(approved).size, 169);
  assert.equal(sha256OfLines(approved), APPROVED_EXCLUDES_SHA256);
});

test("pnpm-workspace.yaml lists only approved entries", () => {
  const yaml = readFileSync(fileURLToPath(new URL("../pnpm-workspace.yaml", import.meta.url)), "utf8");
  const entries = [...yaml.matchAll(/^ {2}- "(.+)"$/gm)].map((match) => match[1]);
  assert.deepEqual(checkApprovedExcludes(entries, loadApprovedExcludes()), []);
});
