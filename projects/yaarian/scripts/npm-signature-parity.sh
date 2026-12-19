#!/usr/bin/env bash
# Keeps npm's provenance-attestation check after the npm -> pnpm migration (T-022, D-026, design note section 3).
# `pnpm audit signatures` checks registry signatures but not attestations. This installs the SAME pnpm-lock.yaml into a
# hoisted (npm-shaped) copy and runs `npm audit signatures` there. Pass = the counts equal the npm baseline on main.
# Usage (from projects/yaarian, after a warm `pnpm install --frozen-lockfile`): bash scripts/npm-signature-parity.sh
set -euo pipefail

# Baseline from `npm ci --ignore-scripts && npm audit signatures` on main (2026-12-19, T-022).
EXPECTED_AUDITED=1350
EXPECTED_SIGNATURES=1350
EXPECTED_ATTESTATIONS=370

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
scratch="$(mktemp -d "${PARITY_SCRATCH_PARENT:-${RUNNER_TEMP:-${source_dir}/data}}/sigtree.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

(cd "$source_dir" && tar --exclude=node_modules --exclude=data --exclude=dist --exclude='.expo' -cf - .) | tar -xf - -C "$scratch"
printf '\nnodeLinker: hoisted\n' >> "$scratch/pnpm-workspace.yaml"
cd "$scratch"
pnpm install --frozen-lockfile --offline

output="$(npm audit signatures 2>&1)" || { echo "$output"; echo "npm audit signatures failed"; exit 1; }
echo "$output"
audited="$(grep -oE 'audited [0-9]+' <<<"$output" | grep -oE '[0-9]+')"
signatures="$(grep -oE '^[0-9]+ packages have verified registry signatures' <<<"$output" | grep -oE '^[0-9]+')"
attestations="$(grep -oE '^[0-9]+ packages have verified attestations' <<<"$output" | grep -oE '^[0-9]+')"
if [[ "$audited" != "$EXPECTED_AUDITED" || "$signatures" != "$EXPECTED_SIGNATURES" || "$attestations" != "$EXPECTED_ATTESTATIONS" ]]; then
  echo "parity FAILED: audited=$audited signatures=$signatures attestations=$attestations," \
    "expected $EXPECTED_AUDITED/$EXPECTED_SIGNATURES/$EXPECTED_ATTESTATIONS"
  exit 1
fi
echo "parity OK: $audited audited, $signatures signatures, $attestations attestations"
