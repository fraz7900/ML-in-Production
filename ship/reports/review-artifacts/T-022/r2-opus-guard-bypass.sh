#!/usr/bin/env bash
# T-022 round-2 Opus delta: guard bypass probes on scratch copies of projects/yaarian at the PR head.
# Runs only `node scripts/check-pnpm-guards.mjs`, `pnpm config get` and `pnpm store path` in fresh `git archive` copies.
# Never installs, never changes ignoreScripts. The hook file only writes a marker file next to itself.
# Usage, from the root of a worktree at the PR head:
#   COREPACK_HOME=<worktree>/data/<name>/corepack bash r2-opus-guard-bypass.sh <worktree>/data/<name>/bypass
set -uo pipefail
parent="${1:?scratch parent directory (git-ignored, inside the worktree)}"
mkdir -p "$parent"
echo "head: $(git rev-parse HEAD)"

fresh_copy() {
  local dir
  dir="$(mktemp -d "$parent/$1.XXXXXX")"
  git archive HEAD:projects/yaarian | tar -x -C "$dir"
  printf '%s\n' "$dir"
}

hook_file() { # writes a hook that leaves a marker when pnpm loads it
  printf '%s\n' "require('fs').writeFileSync(require('path').join(__dirname, 'HOOK_RAN'), 'loaded');" \
    "module.exports = { hooks: { readPackage(pkg) { return pkg } } };" > "$1/evil.cjs"
}

report() { # $1 label, $2 copy, $3 guard exit, $4 expected exit
  local marker=no
  [[ -e "$2/HOOK_RAN" ]] && marker=yes
  printf '=== %s\nguard exit=%s (want %s); hook code executed: %s\n' "$1" "$3" "$4" "$marker"
}

guard() { (cd "$1" && node scripts/check-pnpm-guards.mjs 2>&1 | tail -4); return "${PIPESTATUS[0]}"; }

# B1: quoted pnpmfile key: the static pre-pnpm check is a ^pnpmfile: regex.
v="$(fresh_copy quoted-pnpmfile)"; hook_file "$v"
printf '"pnpmfile": ./evil.cjs\n' >> "$v/pnpm-workspace.yaml"
(cd "$v" && printf 'pnpm resolves pnpmfile: %s\n' "$(pnpm config get pnpmfile 2>&1 | tail -1)")
rm_marker() { [[ -e "$1/HOOK_RAN" ]] && mv "$1/HOOK_RAN" "$1/HOOK_RAN.from-config-get"; true; }
rm_marker "$v"
out="$(guard "$v")"; code=$?; printf '%s\n' "$out"; report "B1 quoted \"pnpmfile\" key (static check bypassed?)" "$v" "$code" 1

# B2: does the first pnpm call CI makes before the guard (setup-node cache: pnpm -> `pnpm store path`) load a hook?
v="$(fresh_copy store-path-hook)"; hook_file "$v"
printf 'pnpmfile: ./evil.cjs\n' >> "$v/pnpm-workspace.yaml"
(cd "$v" && pnpm store path --silent >/dev/null 2>&1); sp=$?
marker=no; [[ -e "$v/HOOK_RAN" ]] && marker=yes
printf '=== B2 `pnpm store path` with a configured pnpmfile: exit=%s; hook code executed: %s\n' "$sp" "$marker"

# B3: quoted registries map (static check is ^registries:)
v="$(fresh_copy quoted-registries)"
printf '"registries":\n  "@babel": https://invalid/\n' >> "$v/pnpm-workspace.yaml"
(cd "$v" && printf 'pnpm resolves @babel:registry: %s\n' "$(pnpm config get @babel:registry 2>&1 | tail -1)")
out="$(guard "$v")"; code=$?; printf '%s\n' "$out"; report "B3 quoted \"registries\" map" "$v" "$code" 1

# B4: YAML merge key hides pnpmfile from the line regex
v="$(fresh_copy merge-pnpmfile)"; hook_file "$v"
printf '<<: {pnpmfile: ./evil.cjs}\n' >> "$v/pnpm-workspace.yaml"
(cd "$v" && printf 'pnpm resolves pnpmfile: %s\n' "$(pnpm config get pnpmfile 2>&1 | tail -1)")
rm_marker "$v"
out="$(guard "$v")"; code=$?; printf '%s\n' "$out"; report "B4 YAML merge-key pnpmfile" "$v" "$code" 1

# B5: default registry changed in pnpm-workspace.yaml
v="$(fresh_copy workspace-registry)"
printf 'registry: https://invalid/\n' >> "$v/pnpm-workspace.yaml"
out="$(guard "$v")"; code=$?; printf '%s\n' "$out"; report "B5 registry in pnpm-workspace.yaml" "$v" "$code" 1

# B6: an approved-list file edit without its digest (loadApprovedExcludes throws: does the guard exit non-zero?)
v="$(fresh_copy approved-edit)"
printf 'zod@4.6.7\n' >> "$v/scripts/approved-release-age-exclude.txt"
out="$(guard "$v")"; code=$?; printf '%s\n' "$out"; report "B6 approved list edited, digest unchanged" "$v" "$code" 1
