// T-022 fix-pass-2 Opus check, proposed failing test for F-T-022-601 (residual of F-T-022-402). Copy into
// projects/yaarian/scripts/ and run: GUARD_PROBE_SCRATCH=<absolute dir outside projects/yaarian> node --test scripts/fix2-opus-601-hook-not-loaded.test.mjs
// pnpm 11.29.0 honours every spelling below (pnpm-workspace.yaml is real YAML; pnpm_config_* is read from the env), the
// guard's static regex misses them, so the guard runs `pnpm config list`, which loads the hook, and only then rejects it.
// At 2fce88b: 5 of 5 fail on the "not loaded" assertion (the guard still exits 1).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
const HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";
const CASES = [
  ["hex-escaped key", '"pnpm\\x66ile": ./evil.cjs', {}],
  ["unicode-escaped key", '"pnpmfil\\u0065": ./evil.cjs', {}],
  ["alias as key", "x-k: &k pnpmfile\n*k : ./evil.cjs", {}],
  ["env pnpm_config_pnpmfile", null, { pnpm_config_pnpmfile: "./evil.cjs" }],
  ["env pnpm_config_global_pnpmfile", null, { pnpm_config_global_pnpmfile: "./evil.cjs" }],
];

for (const [label, workspaceLines, env] of CASES) {
  test(`guard rejects a hook (${label}) WITHOUT loading it`, () => {
    const parent = process.env.GUARD_PROBE_SCRATCH;
    assert.ok(parent, "set GUARD_PROBE_SCRATCH");
    mkdirSync(parent, { recursive: true });
    const dir = mkdtempSync(join(parent, "fix2-601-"));
    cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
    writeFileSync(join(dir, "evil.cjs"), HOOK);
    if (workspaceLines) appendFileSync(join(dir, "pnpm-workspace.yaml"), `\n${workspaceLines}\n`);
    const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.equal(existsSync(join(dir, "HOOK_RAN")), false, "the guard loaded the configured hook before rejecting it");
  });
}
