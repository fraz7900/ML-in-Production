// F-T-022-405: every installed package that declares a lifecycle script needs a recorded `allowBuilds: false` decision,
// and none of them may have run. ignoreScripts stays true; this is the gate that notices a missing decision (pnpm's own
// strictDepBuilds does not, because ignoreScripts short-circuits it). Run with: node --test scripts/installed-builds.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { findBuildsThatMayHaveRun, findUndecidedBuilds } from "./check-installed-builds.mjs";

const DECLARED = [
  { name: "esbuild", version: "0.28.2", script: "postinstall" },
  { name: "@parcel/watcher", version: "2.6.0", script: "install" },
];
const DECISIONS = { esbuild: false, "@parcel/watcher": false, fsevents: false };

test("passes when every installed package with a lifecycle script has an explicit false decision", () => {
  assert.deepEqual(findUndecidedBuilds(DECLARED, DECISIONS), []);
});

test("removing the esbuild decision is reported", () => {
  const withoutEsbuild = Object.fromEntries(Object.entries(DECISIONS).filter(([name]) => name !== "esbuild"));
  assert.deepEqual(findUndecidedBuilds(DECLARED, withoutEsbuild), ["esbuild"]);
});

test("a decision that is true is reported (it needs the human)", () => {
  assert.deepEqual(findUndecidedBuilds(DECLARED, { ...DECISIONS, esbuild: true }), ["esbuild"]);
});

test("a new package that declares a script and has no decision is reported", () => {
  const withNew = [...DECLARED, { name: "sharp", version: "0.34.0", script: "install" }];
  assert.deepEqual(findUndecidedBuilds(withNew, DECISIONS), ["sharp"]);
});

test("a declared build that is not pending (it ran, or was reset) is reported", () => {
  assert.deepEqual(findBuildsThatMayHaveRun(DECLARED, ["esbuild@0.28.2", "@parcel/watcher@2.6.0"]), []);
  assert.deepEqual(findBuildsThatMayHaveRun(DECLARED, ["esbuild@0.28.2"]), ["@parcel/watcher@2.6.0"]);
});
