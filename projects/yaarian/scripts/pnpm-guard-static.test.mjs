// Unit tests of the static pre-pnpm checks (T-022 fix pass 3, D-089; F-T-022-402, 601, 605).
// The integration test writes a scratch copy: GUARD_PROBE_SCRATCH=<absolute dir> (CI sets it).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { repinScratch } from "./guard-test-helpers.mjs";
import { hookEnvProblems, setsWorkspaceKey, yamlFeatureProblems } from "./pnpm-guard-static.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

test("the committed pnpm-workspace.yaml uses only plain keys and values", () => {
  assert.deepEqual(yamlFeatureProblems(readFileSync(`${root}pnpm-workspace.yaml`, "utf8")), []);
});

for (const [label, text] of [
  ["hex escape", '"pnpm\\x66ile": ./evil.cjs'],
  ["unicode escape", '"pnpmfil\\u0065": ./evil.cjs'],
  ["long unicode escape", '"pnpmfil\\U00000065": ./evil.cjs'],
  ["other backslash escape in a quoted key", '"pnpm\\\nfile": ./evil.cjs'],
  ["alias", "x-k: &k pnpmfile\n*k : ./evil.cjs"],
  ["alias in a flow mapping", "{ *k : ./evil.cjs }"],
  ["anchor", "x: &anchor value"],
  ["tag", "!!str pnpmfile: ./evil.cjs"],
  ["explicit tag on a value", "x: !custom value"],
  ["complex key", "? pnpmfile\n: ./evil.cjs"],
  ["complex key in a sequence", "- ? pnpmfile\n  : ./evil.cjs"],
  ["complex key in a flow mapping", "{ ? pnpmfile : ./evil.cjs }"],
  ["directive", "%TAG ! tag:example.com,2026:\n---\nx: 1"],
  ["document marker", "---\nx: 1"],
]) {
  test(`a YAML feature that can hide a key is refused: ${label}`, () => {
    assert.equal(yamlFeatureProblems(`packages:\n  - packages/*\n${text}\n`).length > 0, true);
  });
}

test("a comment that mentions these features is not a problem", () => {
  assert.deepEqual(yamlFeatureProblems("# a \\x66 *k &k !t ? note\nnodeLinker: isolated\n"), []);
});

for (const [label, text] of [
  ["plain", "pnpmfile: ./evil.cjs"],
  ["quoted", '"pnpmfile": ./evil.cjs'],
  ["single quoted", "'pnpmfile': ./evil.cjs"],
  ["indented", "x:\n  pnpmfile: ./evil.cjs"],
  ["flow", "{ pnpmfile: ./evil.cjs }"],
  ["flow in a sequence", "[pnpmfile: ./evil.cjs]"],
  ["space before the colon", "pnpmfile : ./evil.cjs"],
]) {
  test(`a plain, quoted or flow pnpmfile key is still found: ${label}`, () => {
    assert.equal(setsWorkspaceKey(`nodeLinker: isolated\n${text}\n`, "pnpmfile"), true);
  });
}

test("a commented-out key is not a key", () => {
  assert.equal(setsWorkspaceKey("# pnpmfile: ./x.cjs\n", "pnpmfile"), false);
});

for (const name of [
  "pnpm_config_pnpmfile", "PNPM_CONFIG_PNPMFILE", "Pnpm_Config_Pnpmfile", "pnpm_config_global_pnpmfile", "PNPM_CONFIG_GLOBAL_PNPMFILE",
  "pnpm_config_globalPnpmfile", "pnpm-config-pnpmfile", "npm_config_pnpmfile", "pnpm_config_config_dependencies", "pnpm_config_configDependencies",
]) {
  test(`the environment variable ${name} is refused`, () => {
    assert.equal(hookEnvProblems({ [name]: "./evil.cjs" }).length, 1);
  });
}

test("unrelated environment variables are not refused", () => {
  assert.deepEqual(hookEnvProblems({ PATH: "/usr/bin", pnpm_config_registry: "https://registry.npmjs.org/", COREPACK_HOME: "/x" }), []);
});

test("a workspace file pnpm cannot parse fails closed without absolute paths or a stack trace (F-T-022-605)", () => {
  const parent = process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP;
  assert.ok(parent, "set GUARD_PROBE_SCRATCH to an absolute scratch directory");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "guard-unparsable-"));
  cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
  appendFileSync(join(dir, "pnpm-workspace.yaml"), "\nbroken: [unclosed\n");
  repinScratch(dir); // a reviewed hash update, so that the guard reaches pnpm
  const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 1, output);
  assert.match(output, /pnpm guard check FAILED/);
  assert.doesNotMatch(output, /\n\s+at /, "a stack trace was printed");
  assert.equal(output.includes(dir), false, "the scratch (absolute) path was printed");
  assert.equal(output.includes("/home/"), false, "an absolute path was printed");
});
