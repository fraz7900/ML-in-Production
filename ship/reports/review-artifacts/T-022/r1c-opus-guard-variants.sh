#!/usr/bin/env bash
# T-022 round-1 Opus second review (r1c): guard-script variants on scratch copies (F-T-022-302, -303, -304; controls).
# Runs ONLY `node scripts/check-pnpm-guards.mjs` and `pnpm config get` (read-only) in fresh `git archive` copies of
# projects/yaarian. Never installs or fetches with a modified registry setting; never touches ignoreScripts.
# Usage, from the root of a worktree at the PR head (eed6bcb):
#   COREPACK_HOME=<worktree>/data/<name>/corepack bash r1c-opus-guard-variants.sh <worktree>/data/<name>/variants
# The scratch parent must be a git-ignored folder inside the worktree (PROJECT.md "Temporary storage").
set -uo pipefail
parent="${1:?scratch parent directory (git-ignored, inside the worktree)}"
mkdir -p "$parent"

fresh_copy() { # $1 = variant name; prints the copy's projects/yaarian path
  local dir
  dir="$(mktemp -d "$parent/$1.XXXXXX")"
  git archive HEAD projects/yaarian | tar -x -C "$dir"
  printf '%s/projects/yaarian\n' "$dir"
}

run_guard() { # $1 = label, $2 = copy path, $3 = expected exit
  local out code
  out="$(cd "$2" && node scripts/check-pnpm-guards.mjs 2>&1)"; code=$?
  printf '=== %s\nguard exit=%s (expected for a working guard: %s)\n%s\n' "$1" "$code" "$3" "$(printf '%s' "$out" | tail -3)"
}

base="$(fresh_copy baseline)"
run_guard "baseline (unmodified PR head)" "$base" 0

v="$(fresh_copy scoped-npmrc)"
printf '@babel:registry=https://registry.example.invalid/\n' >> "$v/.npmrc"
run_guard "F-T-022-303: scoped registry line in .npmrc" "$v" 1
(cd "$v" && printf 'pnpm config get @babel:registry -> %s\n' "$(pnpm config get @babel:registry)")

v="$(fresh_copy pnpmfile-key)"
mkdir -p "$v/tools"
printf '\npnpmfile: tools/hooks.cjs\n' >> "$v/pnpm-workspace.yaml"
cat > "$v/tools/hooks.cjs" <<'EOF'
// benign reviewer hook: records that pnpm executed it
require("node:fs").appendFileSync(require("node:path").join(__dirname, "MARKER.txt"), `ran: ${process.argv.slice(2).join(" ")}\n`);
module.exports = { hooks: {} };
EOF
run_guard "F-T-022-302: pnpmfile key in pnpm-workspace.yaml (not a .pnpmfile.* file)" "$v" 1
printf 'pnpmfile executions recorded during the guard run: %s\n' "$(wc -l < "$v/tools/MARKER.txt" 2>/dev/null || echo 0)"

v="$(fresh_copy extra-exclude)"
sed -i 's/^minimumReleaseAgeExclude:$/minimumReleaseAgeExclude:\n  - "zod@4.6.7"/' "$v/pnpm-workspace.yaml"
run_guard "F-T-022-304: a 170th exclude entry (not in the D-045/D-048 lists, but locked)" "$v" 1
(cd "$v" && printf 'resolved exclude entries: %s\n' "$(pnpm config get minimumReleaseAgeExclude --json | grep -c '@')")

v="$(fresh_copy allowbuilds-true)"
sed -i 's/^  esbuild: false$/  esbuild: true/' "$v/pnpm-workspace.yaml"
run_guard "control: allowBuilds esbuild true" "$v" 1

v="$(fresh_copy dangerously-allow-all)"
printf '\ndangerouslyAllowAllBuilds: true\n' >> "$v/pnpm-workspace.yaml"
run_guard "control: dangerouslyAllowAllBuilds true" "$v" 1
