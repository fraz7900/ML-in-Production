// Probes the guard script itself (T-022 fix pass 1: F-T-022-401, 402, 403, 405). Each case copies the project files
// into a scratch directory, applies ONE mutation and runs scripts/check-pnpm-guards.mjs there. The clean copy must
// pass; every mutation must fail with a message that names the problem. Mirrors the reviewer's reproduction
// astra-sc-guards.sh (ship/reports/review-artifacts/T-022/).
// Run: GUARD_PROBE_SCRATCH=<absolute dir> node --test scripts/guard-probes.test.mjs (CI uses RUNNER_TEMP).
// The scratch copies are left in place (an agent deletes them with agent-scratch-clean; a CI runner is discarded).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { repinScratch } from "./guard-test-helpers.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const scratchParent = process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP;
const SKIPPED_DIRS = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

function scratchCopy(label) {
  assert.ok(scratchParent, "set GUARD_PROBE_SCRATCH to an absolute scratch directory (CI sets RUNNER_TEMP)");
  mkdirSync(scratchParent, { recursive: true });
  const dir = mkdtempSync(join(scratchParent, `guard-${label}-`));
  cpSync(root, dir, { recursive: true, filter: (source) => !SKIPPED_DIRS.has(source.split("/").pop()) });
  return dir;
}

// A probe mutates a pinned config file and still wants the DEEPER checks to run: re-pin the scratch copy first, as a
// reviewed hash update would (the pin itself is tested in pnpm-guard-pins.test.mjs).
function runGuard(dir) {
  repinScratch(dir);
  const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const MUTATIONS = {
  scoped: {
    expect: /scoped registry/i,
    apply: (dir) => appendFileSync(join(dir, ".npmrc"), "@babel:registry=https://registry.example.invalid/\n"),
  },
  scoped_workspace: {
    expect: /scoped registry|registries/i,
    apply: (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), '\nregistries:\n  "@babel": "https://registry.example.invalid/"\n'),
  },
  hook: {
    expect: /pnpmfile/i,
    apply: (dir) => {
      appendFileSync(join(dir, "pnpm-workspace.yaml"), "\npnpmfile: ./custom.cjs\n");
      writeFileSync(join(dir, "custom.cjs"), "module.exports = { hooks: { readPackage: (pkg) => pkg } };\n");
    },
  },
  global_hook: {
    expect: /globalPnpmfile/,
    apply: (dir) => {
      appendFileSync(join(dir, "pnpm-workspace.yaml"), "\nglobalPnpmfile: ./custom.cjs\n");
      writeFileSync(join(dir, "custom.cjs"), "module.exports = { hooks: { readPackage: (pkg) => pkg } };\n");
    },
  },
  config_dependencies: {
    expect: /configDependencies/,
    apply: (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), "\nconfigDependencies:\n  left-pad: 1.3.0\n"),
  },
  default_hook: {
    expect: /\.pnpmfile/i,
    apply: (dir) => writeFileSync(join(dir, ".pnpmfile.cjs"), "module.exports = {};\n"),
  },
  extra: {
    expect: /not in the approved/i,
    apply: (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), '  - "zod@4.6.7"\n'),
  },
  duplicate: {
    expect: /duplicate/i,
    apply: (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), '  - "ws@8.23.3"\n'),
  },
  unlocked: {
    expect: /not in pnpm-lock\.yaml/i,
    apply: (dir) => appendFileSync(join(dir, "pnpm-workspace.yaml"), '  - "missing@1.0.0"\n'),
  },
  age_floor: {
    expect: /minimumReleaseAge is 1440/,
    apply: (dir) => {
      const file = join(dir, "pnpm-workspace.yaml");
      writeFileSync(file, readFileSync(file, "utf8").replace(/^minimumReleaseAge: 20160 /m, "minimumReleaseAge: 1440  "));
    },
  },
  missing: {
    expect: /allowBuilds/,
    apply: (dir) => {
      const file = join(dir, "pnpm-workspace.yaml");
      writeFileSync(file, readFileSync(file, "utf8").replace(/^ {2}esbuild: false\n/m, ""));
    },
  },
};

test("clean copy passes the guard", () => {
  const { status, output } = runGuard(scratchCopy("clean"));
  assert.equal(status, 0, output);
});

for (const [label, { expect, apply }] of Object.entries(MUTATIONS)) {
  test(`guard rejects: ${label}`, () => {
    const dir = scratchCopy(label);
    apply(dir);
    const { status, output } = runGuard(dir);
    assert.equal(status, 1, `expected the guard to fail for ${label}, it exited ${status}: ${output}`);
    assert.match(output, expect);
  });
}

test("the pre-install lock check fails when the esbuild build decision is removed (astra-sc-build.sh scenario, F-T-022-405)", () => {
  const dir = scratchCopy("lock-build");
  MUTATIONS.missing.apply(dir);
  const result = spawnSync("node", ["scripts/verify-lock-signatures.mjs"], { cwd: dir, encoding: "utf8" });
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.match(result.stderr, /esbuild@\S+ declares a lifecycle script and has no allowBuilds: false decision/);
});

test("removing entries from the exclude list is allowed (it must be possible to shrink it)", () => {
  const dir = scratchCopy("shrink");
  const file = join(dir, "pnpm-workspace.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^ {2}- "ws@8\.23\.3"\n/m, ""));
  const { status, output } = runGuard(dir);
  assert.equal(status, 0, output);
});
