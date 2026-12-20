// T-022 round-2 Opus delta, proposed failing test for F-T-022-402 (residual). Copy into projects/yaarian/scripts/ and
// run: GUARD_PROBE_SCRATCH=<absolute dir> node --test scripts/r2-opus-402-hook-not-loaded.test.mjs
// Fix brief: "reject any configured pnpmfile ... before the guard invokes any other pnpm command". The guard must fail
// AND the configured hook's code must never be loaded by the guard (today the static check records the problem, then
// section 2 calls `pnpm config list`, which loads the hook).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIPPED = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);
const HOOK = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');\nmodule.exports = { hooks: {} };\n";

for (const [label, line] of [["plain", "pnpmfile: ./evil.cjs"], ["quoted", '"pnpmfile": ./evil.cjs'], ["global", "globalPnpmfile: ./evil.cjs"]]) {
  test(`guard rejects a ${label} hook WITHOUT loading it`, () => {
    const parent = process.env.GUARD_PROBE_SCRATCH;
    assert.ok(parent, "set GUARD_PROBE_SCRATCH");
    mkdirSync(parent, { recursive: true });
    const dir = mkdtempSync(join(parent, `r2-402-${label}-`));
    cpSync(root, dir, { recursive: true, filter: (p) => !SKIPPED.has(p.split("/").pop()) });
    writeFileSync(join(dir, "evil.cjs"), HOOK);
    appendFileSync(join(dir, "pnpm-workspace.yaml"), `\n${line}\n`);
    const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.equal(existsSync(join(dir, "HOOK_RAN")), false, "the guard loaded the configured hook before rejecting it");
  });
}
