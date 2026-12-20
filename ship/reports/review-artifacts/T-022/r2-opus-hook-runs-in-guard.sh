#!/usr/bin/env bash
# T-022 round-2 Opus delta (F-T-022-501): the guard's static pnpmfile check records a problem but does not stop, so the
# guard's own first pnpm call (`pnpm config list`) still loads the configured hook. The hook here only writes a marker.
# Only `node scripts/check-pnpm-guards.mjs` runs; no `pnpm config get` beforehand, so any marker comes from the guard.
# Usage, from the root of a worktree at the PR head:
#   COREPACK_HOME=<worktree>/data/<name>/corepack bash r2-opus-hook-runs-in-guard.sh <worktree>/data/<name>/hookrun
set -uo pipefail
parent="${1:?scratch parent directory (git-ignored, inside the worktree)}"
mkdir -p "$parent"
echo "head: $(git rev-parse HEAD)"
for form in plain quoted; do
  d="$(mktemp -d "$parent/$form.XXXXXX")"
  git archive HEAD:projects/yaarian | tar -x -C "$d"
  printf '%s\n' "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');" \
    "module.exports = { hooks: {} };" > "$d/evil.cjs"
  if [[ $form == plain ]]; then printf 'pnpmfile: ./evil.cjs\n' >> "$d/pnpm-workspace.yaml"
  else printf '"pnpmfile": ./evil.cjs\n' >> "$d/pnpm-workspace.yaml"; fi
  (cd "$d" && node scripts/check-pnpm-guards.mjs 2>&1 | tail -3); code=${PIPESTATUS[0]}
  ran=no; [[ -e "$d/HOOK_RAN" ]] && ran=yes
  echo "=== $form pnpmfile key: guard exit=$code (want 1); hook code executed during the guard: $ran (want no)"
done
