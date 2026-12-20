// T-022 fix-pass-3 Opus check: proposed failing tests for F-T-022-701 and F-T-022-702. Copy into projects/yaarian/scripts/
// and run: GUARD_PROBE_SCRATCH=<absolute dir outside projects/yaarian> node --test scripts/fix3-opus-701-702.test.mjs
// At dd8b4d7: the 4 inline-comment cases (701) and the diagnostic case (702) fail; the hook cases pass (no regression).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { setsWorkspaceKey, yamlFeatureProblems } from "./pnpm-guard-static.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

// 701: a trailing comment is not YAML content; prose such as *only*, !important, R&D or C:\x must not trip the allow rule.
for (const [label, line] of [
  ["emphasis", "nodeLinker: isolated   # *only* this linker"],
  ["bang", "saveExact: true   # !important"],
  ["ampersand", "ignoreScripts: true   # R&D &co"],
  ["backslash", "verifyStoreIntegrity: true   # see C:\\pnpm"],
]) {
  test(`a trailing comment with YAML-looking prose is not refused (F-T-022-701): ${label}`, () => {
    assert.deepEqual(yamlFeatureProblems(`packages:\n  - packages/*\n${line}\n`), []);
  });
}

// Must stay refused after any 701 fix (no regression): a '#' inside a quoted scalar is not a comment.
for (const [label, text] of [
  ["escape after a quoted hash", '"pnpm#\\x66ile": ./evil.cjs'],
  ["alias after a quoted hash value", "x: 'a #' \n*k : ./evil.cjs"],
]) {
  test(`still refused after a comment-stripping fix: ${label}`, () => {
    assert.equal(yamlFeatureProblems(`x-k: 1\n${text}\n`).length > 0 || setsWorkspaceKey(text, "pnpmfile"), true);
  });
}

// 702: when pnpm cannot read the config, the guard keeps pnpm's own reason (it carries no path: "... (line:col)").
test("a workspace file pnpm cannot parse: the guard prints pnpm's reason, without paths (F-T-022-702)", () => {
  const parent = process.env.GUARD_PROBE_SCRATCH;
  assert.ok(parent, "set GUARD_PROBE_SCRATCH");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "fix3-702-"));
  cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
  appendFileSync(join(dir, "pnpm-workspace.yaml"), "\nbroken: [unclosed\n");
  const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1, output);
  assert.equal(output.includes(dir), false, "an absolute path was printed");
  assert.match(output, /\(\d+:\d+\)/, "pnpm's parse location was dropped: the developer cannot see what is wrong");
});
