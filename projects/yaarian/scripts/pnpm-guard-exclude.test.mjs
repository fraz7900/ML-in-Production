// Run with: node --test scripts/pnpm-guard-exclude.test.mjs (T-022, D-051).
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXCLUDE_LAST_VALID_DAY, checkExcludeList } from "./pnpm-guard-exclude.mjs";

const LOCKED = new Set(["@babel/core@7.29.20", "metro@0.88.2", "ws@8.23.3"]);
const ENTRIES = ["@babel/core@7.29.20", "ws@8.23.3"];

test("passes on the last valid day while every entry is locked", () => {
  assert.deepEqual(checkExcludeList(ENTRIES, LOCKED, EXCLUDE_LAST_VALID_DAY), []);
});

test("fails the day after the last valid day while the list is non-empty", () => {
  const problems = checkExcludeList(ENTRIES, LOCKED, "2027-01-01");
  assert.equal(problems.length, 1);
  assert.match(problems[0], /after 2026-12-31/);
});

test("an empty list passes on any date", () => {
  assert.deepEqual(checkExcludeList([], LOCKED, "2027-06-01"), []);
});

test("fails for an entry that is not in the lockfile", () => {
  const problems = checkExcludeList([...ENTRIES, "left-pad@1.3.0"], LOCKED, "2026-12-19");
  assert.deepEqual(problems, ["minimumReleaseAgeExclude entry left-pad@1.3.0 is not in pnpm-lock.yaml"]);
});

test("fails for an entry that is not an exact name@version", () => {
  const problems = checkExcludeList(["ws@^8.23.3", "ws"], LOCKED, "2026-12-19");
  assert.equal(problems.length, 2);
  assert.ok(problems.every((problem) => problem.includes("not an exact name@version")));
});
