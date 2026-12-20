// Shared helpers of the guard tests (T-022 fix pass 4, D-096). Not a test file itself.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const SKIPPED_DIRS = new Set(["node_modules", "data", "dist", "android", "ios", ".expo"]);

export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** A scratch copy of the project (no node_modules) under GUARD_PROBE_SCRATCH (CI: RUNNER_TEMP). */
export function scratchProject(label) {
  const parent = process.env.GUARD_PROBE_SCRATCH ?? process.env.RUNNER_TEMP;
  if (!parent) throw new Error("set GUARD_PROBE_SCRATCH to an absolute scratch directory (CI sets RUNNER_TEMP)");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, `guard-${label}-`));
  cpSync(projectRoot, dir, { recursive: true, filter: (source) => !SKIPPED_DIRS.has(source.split("/").pop()) });
  return dir;
}

/**
 * Simulates a REVIEWED hash update in a scratch copy: rewrites the pinned digests of pnpm-workspace.yaml and .npmrc to
 * the scratch files as they are now, so a probe can reach the deeper checks of the guard. No-op when the pin does not
 * exist (older commits). The pin itself is tested without calling this.
 */
export function repinScratch(dir) {
  const file = join(dir, "scripts", "pnpm-guard-static.mjs");
  let text = readFileSync(file, "utf8");
  for (const name of ["pnpm-workspace.yaml", ".npmrc"]) {
    const digest = sha256(readFileSync(join(dir, name), "utf8"));
    text = text.replace(new RegExp(`("${name.replaceAll(".", "\\.")}": ")[0-9a-f]{64}(")`), `$1${digest}$2`);
  }
  writeFileSync(file, text);
}

/** A directory with a `pnpm` wrapper that logs each launch to <dir>/calls and then runs the real pnpm. */
export function pnpmCallCounter(dir) {
  const real = spawnSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" }).stdout.trim();
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pnpm"), `#!/bin/sh\necho call >> "${dir}/calls"\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, "pnpm"), 0o755);
  return {
    env: { PATH: `${bin}:${process.env.PATH}` },
    calls: () => (existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean).length : 0),
  };
}

export function runGuard(dir, env = {}) {
  const result = spawnSync("node", ["scripts/check-pnpm-guards.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
