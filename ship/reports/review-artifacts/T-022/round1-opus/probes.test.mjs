// T-022 round 1, Opus second review: failing-first reproductions (F-T-022-51..54).
// Each probe copies projects/yaarian (no node_modules) into a scratch dir, makes ONE hand edit, and runs the PR's own
// scripts. Today every probe except the control exits 0, so these tests FAIL; they pass once the scripts are fixed.
//
// Run (needs pnpm 11.29.0 on PATH, no install needed):
//   YAARIAN_DIR=<checkout>/projects/yaarian NPM_LOCK=<main package-lock.json> PROBE_DIR=<worktree>/data/probe \
//     node --test probes.test.mjs
// NPM_LOCK: `git show <branch point>:projects/yaarian/package-lock.json`. PROBE_DIR must be git-ignored scratch.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

const { YAARIAN_DIR, NPM_LOCK, PROBE_DIR } = process.env;
assert.ok(YAARIAN_DIR && NPM_LOCK && PROBE_DIR, "set YAARIAN_DIR, NPM_LOCK and PROBE_DIR");
const SKIP = new Set(["node_modules", "data", "dist", ".expo", "android", "ios", ".review-scratch"]);

function probeCopy(name, edits) {
  const dir = join(PROBE_DIR, name);
  mkdirSync(dir, { recursive: true });
  cpSync(YAARIAN_DIR, dir, {
    recursive: true,
    filter: (src) => !relative(YAARIAN_DIR, src).split(sep).some((part) => SKIP.has(part)),
  });
  for (const [file, from, to] of edits) {
    const path = join(dir, file);
    const text = readFileSync(path, "utf8");
    assert.ok(text.includes(from), `probe anchor missing in ${file}: ${from.slice(0, 60)}`);
    writeFileSync(path, text.replace(from, to));
  }
  return dir;
}
const run = (dir, args) => spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
const guard = (dir) => run(dir, ["scripts/check-pnpm-guards.mjs"]);
const lockDiff = (dir) => run(dir, ["scripts/lockfile-diff.mjs", "--npm", NPM_LOCK, "--pnpm", "pnpm-lock.yaml"]);

const ZOD_PACKAGE = "  zod@4.6.7:\n    resolution: {integrity: sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==}\n";
const FAKE_INTEGRITY = `sha512-${"A".repeat(86)}==`;

test("control: the committed tree passes the guard and lockfile-diff", () => {
  const dir = probeCopy("control", []);
  assert.equal(guard(dir).status, 0);
  assert.equal(lockDiff(dir).status, 0);
});

test("F-T-022-51: lockfile-diff must fail when a dependency edge is retargeted (ws 7 -> 8 for react-devtools-core)", () => {
  const dir = probeCopy("edge-retarget", [[
    "pnpm-lock.yaml",
    "  react-devtools-core@6.1.5:\n    dependencies:\n      shell-quote: 1.12.0\n      ws: 7.5.15\n",
    "  react-devtools-core@6.1.5:\n    dependencies:\n      shell-quote: 1.12.0\n      ws: 8.23.3\n",
  ]]);
  assert.equal(lockDiff(dir).status, 1, "a sneaked major bump of a transitive dependency passed lockfile-diff");
});

test("F-T-022-51: lockfile-diff must see a flow-style packages entry (parser miss)", () => {
  const dir = probeCopy("flow-entry-diff", [[
    "pnpm-lock.yaml", ZOD_PACKAGE, `${ZOD_PACKAGE}\n  zod@4.6.8: {resolution: {integrity: ${FAKE_INTEGRITY}}}\n`,
  ]]);
  assert.equal(lockDiff(dir).status, 1, "an extra package written in YAML flow style is invisible to lockfile-diff");
});

test("F-T-022-52: the guard must reject a non-registry (tarball) resolution in flow style", () => {
  const dir = probeCopy("flow-tarball-guard", [[
    "pnpm-lock.yaml", ZOD_PACKAGE, `${ZOD_PACKAGE}\n  zod@4.6.8: {resolution: {tarball: 'https://registry.example.invalid/zod-4.6.8.tgz'}}\n`,
  ]]);
  assert.equal(guard(dir).status, 1, "a tarball resolution passed the registry-only check");
});

test("F-T-022-52: the guard must reject a scoped alternate registry in .npmrc", () => {
  const dir = probeCopy("scoped-registry", [[
    ".npmrc", "registry=https://registry.npmjs.org/\n",
    "registry=https://registry.npmjs.org/\n@livekit:registry=https://registry.example.invalid/\n",
  ]]);
  assert.equal(guard(dir).status, 1, "pnpm resolves @livekit:registry to the alternate registry; the guard passed");
});

test("F-T-022-53: the guard must pin the D-051 list to exactly the 169 approved entries", () => {
  const dir = probeCopy("exclude-170", [
    ["pnpm-lock.yaml", ZOD_PACKAGE, `${ZOD_PACKAGE}\n  zod@4.6.8:\n    resolution: {integrity: ${FAKE_INTEGRITY}}\n`],
    ["pnpm-workspace.yaml", '  - "ws@8.23.3"\n', '  - "ws@8.23.3"\n  - "zod@4.6.8"\n'],
  ]);
  assert.equal(guard(dir).status, 1, "a 170th (young, locked) exclude entry passed the guard before 2026-12-31");
});
