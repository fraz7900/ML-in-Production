#!/usr/bin/env bash
# T-022 round-2 Opus delta: the astra-sc-build.sh scenario against the D-072 replacement gates on a REAL install.
# In a git-archive copy, remove only `esbuild: false` (ignoreScripts stays true), then run every gate CI runs:
# the guard, the pre-install lock check, the frozen install, and the post-install check. Expected under D-072: the
# install itself still succeeds (ignoreScripts short-circuits builds), and the guard, the pre-install check and the
# post-install check all fail. Also confirms esbuild's postinstall did not run (bin/esbuild still the JS stub).
# Uses the shared pnpm store (frozen lockfile, no new package).
# Usage, from the root of a worktree at the PR head:
#   COREPACK_HOME=<worktree>/data/<name>/corepack bash r2-opus-build-gate.sh <worktree>/data/<name>/buildgate
set -uo pipefail
parent="${1:?scratch parent directory (git-ignored, inside the worktree)}"
mkdir -p "$parent"
echo "head: $(git rev-parse HEAD)"
d="$(mktemp -d "$parent/missing-esbuild.XXXXXX")"
git archive HEAD:projects/yaarian | tar -x -C "$d"
cd "$d"
sed -i '/^  esbuild: false$/d' pnpm-workspace.yaml
grep -q '^ignoreScripts: true ' pnpm-workspace.yaml && echo "ignoreScripts: true kept"
node scripts/check-pnpm-guards.mjs 2>&1 | tail -2; echo "=== guard exit ${PIPESTATUS[0]} (want 1)"
node scripts/verify-lock-signatures.mjs 2>&1 | tail -2; echo "=== pre-install lock check exit ${PIPESTATUS[0]} (want 1)"
pnpm install --frozen-lockfile 2>&1 | tail -2; echo "=== frozen install exit ${PIPESTATUS[0]} (D-072: expected 0, replaced criterion)"
node scripts/check-installed-builds.mjs 2>&1 | tail -3; echo "=== post-install check exit ${PIPESTATUS[0]} (want 1)"
stub="$(find node_modules/.pnpm -path '*/node_modules/esbuild/bin/esbuild' -type f | head -1)"
echo "esbuild bin: $(wc -c < "$stub") bytes; first line: $(head -c 40 "$stub" | head -1)"
