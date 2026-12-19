#!/usr/bin/env bash
# Reviewer probe (T-022 round 1, Opus): run scripts/check-pnpm-guards.mjs against mutated SCRATCH copies of
# projects/yaarian. Nothing is installed or fetched; only `pnpm config get` runs. Tracked files are never edited.
# Usage: bash guard-variants.sh <worktree> <scratch-parent>
set -uo pipefail
wt="$1"; parent="$2"
mkdir -p "$parent"
variant() {
  local name="$1"; shift
  local dir="$parent/$name"
  mkdir -p "$dir"
  git -C "$wt" archive HEAD projects/yaarian | tar -x -C "$dir"
  local y="$dir/projects/yaarian"
  ( cd "$y" && "$@" )
  echo "### variant: $name"
  ( cd "$y" && node scripts/check-pnpm-guards.mjs 2>&1 | tail -4 ); echo "guard exit=${PIPESTATUS[0]}"
}
variant baseline true
variant npmrc-scoped-registry sh -c 'printf "%s\n" "@livekit:registry=https://registry.example.invalid/" >> .npmrc; echo "effective @livekit:registry: $(pnpm config get @livekit:registry)"'
variant npmrc-default-registry sh -c 'sed -i "s#^registry=.*#registry=https://registry.example.invalid/#" .npmrc'
variant workspace-configDependencies sh -c 'printf "%s\n" "configDependencies:" "  some-config-pkg: \"1.0.0+sha512-AAAA\"" >> pnpm-workspace.yaml; echo "effective configDependencies: $(pnpm config get configDependencies --json)"'
variant workspace-packageExtensions sh -c 'printf "%s\n" "packageExtensions:" "  zod:" "    dependencies:" "      left-pad: \"1.3.0\"" >> pnpm-workspace.yaml; echo "effective packageExtensions: $(pnpm config get packageExtensions --json)"'
variant allowBuilds-true sh -c 'sed -i "s#^  esbuild: false#  esbuild: true#" pnpm-workspace.yaml'
variant dangerouslyAllowAllBuilds sh -c 'printf "%s\n" "dangerouslyAllowAllBuilds: true" >> pnpm-workspace.yaml'
variant exclude-wildcard sh -c 'printf "%s\n" "  - \"*\"" >> pnpm-workspace.yaml'
