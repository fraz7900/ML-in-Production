// Failing tests proposed by the T-022 fix-pass-4 Opus check (F-T-022-901, 902). Copy into projects/yaarian/scripts/
// and run with `node --test scripts/fix4-opus-901-902.test.mjs` (pinned pnpm 11.29.0 on PATH, GUARD_PROBE_SCRATCH set).
// Both FAIL at b05b464.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { lockEntriesByDocument, lockHeaderCount } from "./verify-lock-signatures.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const lockText = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");

test("F-T-022-901: a column-0 YAML comment in a packages section is rejected, never silently shrinks coverage", () => {
  const mutated = lockText.replace("\n  fsevents@2.3.3:\n", "\n# reviewed\n  fsevents@2.3.3:\n");
  let entries;
  try {
    entries = lockEntriesByDocument(mutated).flat();
  } catch (error) {
    assert.match(error.message, /^lockfile line \d+/);
    return;
  }
  // If it does not throw, coverage must still be complete and fsevents must still be verified.
  assert.equal(entries.length, lockEntriesByDocument(lockText).flat().length, `parsed ${entries.length}, headers ${lockHeaderCount(mutated)}`);
  assert.ok(entries.some((e) => e.name === "fsevents"), "fsevents@2.3.3 dropped out of the signature check");
});

test("F-T-022-902: an escaped globalPnpmfile key or an oversized global config never loads a hook inside the guard", () => {
  const parent = process.env.GUARD_PROBE_SCRATCH;
  assert.ok(parent, "set GUARD_PROBE_SCRATCH");
  const hook = "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'x');\nmodule.exports = { hooks: {} };\n";
  const pad = `# ${"x".repeat(200)}\n`.repeat(5500);
  for (const body of ['"globalPnpm\\x66ile": <DIR>/evil.cjs\n', '"globalPnpmfil\\u0065": <DIR>/evil.cjs\n', `${pad}globalPnpmfile: <DIR>/evil.cjs\n`]) {
    const dir = mkdtempSync(join(parent, "f902-"));
    cpSync(root, dir, { recursive: true, filter: (p) => !["node_modules", "data", "dist", "android", "ios", ".expo"].includes(p.split("/").pop()) });
    writeFileSync(join(dir, "evil.cjs"), hook);
    mkdirSync(join(dir, "xdg", "pnpm"), { recursive: true });
    mkdirSync(join(dir, "home"), { recursive: true });
    writeFileSync(join(dir, "xdg", "pnpm", "config.yaml"), body.replaceAll("<DIR>", dir));
    const guard = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], {
      cwd: dir, encoding: "utf8", env: { ...process.env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "xdg") },
    });
    assert.equal(guard.status, 1);
    assert.equal(existsSync(join(dir, "HOOK_RAN")), false, `the global hook ran inside the guard (${body.length > 1000 ? "oversized file" : body.trim()})`);
  }
});
