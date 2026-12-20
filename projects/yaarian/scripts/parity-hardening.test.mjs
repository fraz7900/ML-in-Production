// T-022 fix pass 4 (D-096): F-T-022-801 (the D-072 check after the hoisted install), 802 (npm audit exit statuses) and
// 804 (strict lockfile parsing: 1154 of 1154). In-process versions of the reviewer's reproductions
// (scripts/review-repros/r2-astra-hoisted.mjs, r2-astra-parity-test.mjs, r2-astra-parser.py), which need a retained
// hoisted tree and are run by hand; these run in CI.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { declaredBuilds, installedBuildProblems } from "./check-installed-builds.mjs";
import { npmAuditProblems } from "./npm-signature-parity.mjs";
import { lockEntries, lockHeaderCount } from "./verify-lock-signatures.mjs";
import { projectRoot } from "./guard-test-helpers.mjs";

const lock = readFileSync(`${projectRoot}pnpm-lock.yaml`, "utf8");

// --- 802
test("both npm audit exits must be zero", () => {
  assert.deepEqual(npmAuditProblems([{ label: "audit signatures", status: 0 }, { label: "audit signatures --json", status: 0 }]), []);
});

for (const [label, bad] of [
  ["exit 1", { status: 1 }],
  ["a signal", { status: null, signal: "SIGKILL" }],
  ["a spawn error", { status: null, error: new Error("spawn npm ENOENT") }],
  ["no status at all", {}],
]) {
  for (const position of [0, 1]) {
    test(`npm audit ${label} in call ${position + 1} is a failure before any output is read`, () => {
      const results = [{ label: "audit signatures", status: 0 }, { label: "audit signatures --json", status: 0 }];
      results[position] = { label: results[position].label, ...bad };
      const problems = npmAuditProblems(results);
      assert.equal(problems.length, 1);
      assert.match(problems[0], new RegExp(results[position].label));
      assert.doesNotMatch(problems[0], /[\\/]home[\\/]/);
    });
  }
}

// --- 801
function hoistedTree() {
  const parent = process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP;
  assert.ok(parent, "set GUARD_PROBE_SCRATCH");
  mkdirSync(parent, { recursive: true });
  const root = `${mkdtempSync(join(parent, "hoisted-"))}/`;
  const put = (path, manifest) => {
    mkdirSync(join(root, "node_modules", path), { recursive: true });
    writeFileSync(join(root, "node_modules", path, "package.json"), JSON.stringify(manifest));
  };
  put("esbuild", { name: "esbuild", version: "0.28.2", scripts: { postinstall: "node install.js" } });
  put("@parcel/watcher", { name: "@parcel/watcher", version: "2.6.0", scripts: { install: "node-gyp-build" } });
  put("left-pad", { name: "left-pad", version: "1.3.0" });
  put("tool", { name: "tool", version: "1.0.0" });
  put("tool/node_modules/@scope/nested", { name: "@scope/nested", version: "1.0.0", scripts: { preinstall: "echo hi" } });
  writeFileSync(join(root, "node_modules", ".modules.yaml"), JSON.stringify({ pendingBuilds: ["esbuild@0.28.2", "@parcel/watcher@2.6.0", "@scope/nested@1.0.0"] }));
  return root;
}

test("declaredBuilds finds the install scripts of a hoisted tree, including nested copies", () => {
  const found = declaredBuilds(hoistedTree()).map(({ name, version }) => `${name}@${version}`).sort();
  assert.deepEqual(found, ["@parcel/watcher@2.6.0", "@scope/nested@1.0.0", "esbuild@0.28.2"]);
});

test("a hoisted tree with a decision for every script and every build pending passes the D-072 check", () => {
  assert.deepEqual(installedBuildProblems(hoistedTree(), { esbuild: false, "@parcel/watcher": false, "@scope/nested": false }), []);
});

test("a hoisted tree with a missing decision or a build that is not pending fails the D-072 check", () => {
  const root = hoistedTree();
  assert.equal(installedBuildProblems(root, { esbuild: false, "@parcel/watcher": false }).length, 1);
  writeFileSync(join(root, "node_modules", ".modules.yaml"), JSON.stringify({ pendingBuilds: ["@parcel/watcher@2.6.0", "@scope/nested@1.0.0"] }));
  const problems = installedBuildProblems(root, { esbuild: false, "@parcel/watcher": false, "@scope/nested": false });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /esbuild@0\.28\.2/);
});

test("the parity script runs the D-072 check on the tree it just installed, before auditing it", () => {
  const code = readFileSync(`${projectRoot}scripts/npm-signature-parity.mjs`, "utf8");
  const afterInstall = code.slice(code.indexOf("const install = run("), code.indexOf("const text = run("));
  assert.match(afterInstall, /installedBuildProblems\(/);
  assert.match(afterInstall, /check-installed-builds/);
});

// --- 804
test("the committed lockfile parses to 1154 entries and as many package headers", () => {
  assert.equal(lockEntries(lock).length, 1154);
  assert.equal(lockHeaderCount(lock), 1154);
});

for (const [label, change] of [
  ["a trailing comment on a header", (text) => text.replace("\n  fsevents@2.3.3:\n", "\n  fsevents@2.3.3: # optional\n")],
  ["a double-quoted header", (text) => text.replace("\n  fsevents@2.3.3:\n", '\n  "fsevents@2.3.3":\n')],
  ["a header with a trailing space", (text) => text.replace("\n  fsevents@2.3.3:\n", "\n  fsevents@2.3.3: \n")],
  ["a header without a resolution line", (text) => text.replace(/\n {2}fsevents@2\.3\.3:\n {4}resolution: \{integrity: sha512-[A-Za-z0-9+/=]+\}\n/, "\n  fsevents@2.3.3:\n")],
  ["a resolution with an extra field", (text) => text.replace(/(\n {2}fsevents@2\.3\.3:\n {4}resolution: \{integrity: sha512-[A-Za-z0-9+/=]+)\}/, "$1, tarball: https://example.invalid/x.tgz}")],
]) {
  test(`the lockfile parser fails on ${label} instead of dropping the entry`, () => {
    const variant = change(lock);
    assert.notEqual(variant, lock, "the mutation did not apply");
    assert.throws(() => lockEntries(variant), (error) => /lockfile/i.test(error.message) && /line \d+/.test(error.message) && !/[\\/]home[\\/]/.test(error.message));
  });
}
