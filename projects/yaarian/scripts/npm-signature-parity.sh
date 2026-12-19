#!/usr/bin/env bash
# Keeps npm's provenance-attestation check after the npm -> pnpm migration (T-022, D-026, design note section 3).
# `pnpm audit signatures` checks registry signatures but not attestations. This installs the SAME pnpm-lock.yaml into a
# hoisted (npm-shaped) copy and runs `npm audit signatures` there. Pass = no invalid or missing signature, and the SET of
# attested name@version equals the npm baseline on main (same count and same sorted-list digest).
# The set, not the instance count, is compared: npm audits every installed copy, and npm and pnpm place duplicate
# versions in different numbers of directories (npm baseline: 1350 audited copies, 370 attested copies; the pnpm hoisted
# copy has fewer), so instance counts differ while the resolved packages are identical (scripts/lockfile-diff.mjs).
# Usage (from projects/yaarian, after a warm `pnpm install --frozen-lockfile`): bash scripts/npm-signature-parity.sh
set -euo pipefail

# Baseline from `npm ci --ignore-scripts && npm audit signatures --json --include-attestations` on main (2026-12-19,
# T-022), unique name@version with a provenance attestation, `sort`ed, one per line: 306 entries, sha256 afb80f21...4337.
# The pnpm set is that baseline minus react@19.3.1 (documented deviation D-048: npm hoisted react 19.3.1 at the root for
# react-dom's peer, pnpm keeps the apps' react 19.3.0, which is in both sets). Remove this note and restore 306 and
# afb80f2164af88b4815b555ded18160f234937665275c81463b1a1350aee4337 if the app's react pin ever moves to 19.3.1.
EXPECTED_ATTESTED_UNIQUE=305
EXPECTED_ATTESTED_SHA256=9d2d83feb45a81b77fd6ad68000508a2da3702aca2aec4f6d391a133a127448c

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
scratch="$(mktemp -d "${PARITY_SCRATCH_PARENT:-${RUNNER_TEMP:-${source_dir}/data}}/sigtree.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT

(cd "$source_dir" && tar --exclude=node_modules --exclude=data --exclude=dist --exclude='.expo' --exclude=android --exclude=ios -cf - .) | tar -xf - -C "$scratch"
sed -i 's/^nodeLinker: isolated.*$/nodeLinker: hoisted/' "$scratch/pnpm-workspace.yaml"
grep -q '^nodeLinker: hoisted$' "$scratch/pnpm-workspace.yaml" || { echo "could not switch the scratch copy to nodeLinker: hoisted"; exit 1; }
cd "$scratch"
pnpm install --frozen-lockfile --offline

report="$scratch/audit.json"
npm audit signatures --json --include-attestations > "$report" || { cat "$report"; echo "npm audit signatures failed"; exit 1; }
node -e '
  const audit = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  if (audit.invalid.length > 0 || audit.missing.length > 0) {
    console.log(`invalid: ${audit.invalid.length}, missing: ${audit.missing.length}`);
    process.exit(1);
  }
  const attested = new Set(audit.verified.filter((pkg) => pkg.attestations?.provenance).map((pkg) => `${pkg.name}@${pkg.version}`));
  console.log([...attested].sort().join("\n"));
' "$report" > "$scratch/attested.txt" || { echo "npm audit signatures reported invalid or missing signatures"; exit 1; }
count="$(wc -l < "$scratch/attested.txt" | tr -d ' ')"
digest="$(sha256sum "$scratch/attested.txt" | cut -d' ' -f1)"
if [[ "$count" != "$EXPECTED_ATTESTED_UNIQUE" || "$digest" != "$EXPECTED_ATTESTED_SHA256" ]]; then
  echo "parity FAILED: attested=$count sha256=$digest, expected $EXPECTED_ATTESTED_UNIQUE $EXPECTED_ATTESTED_SHA256"
  exit 1
fi
echo "parity OK: no invalid or missing signatures, $count attested name@version identical to the npm baseline"
