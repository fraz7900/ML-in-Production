#!/usr/bin/env bash
# From repo root. Run the install step with D-028 approval. Use agent-scratch-clean after review.
set -eu
base="$PWD/data/astra-sc"
export COREPACK_HOME="$base/corepack"
mkdir -p "$base"
dir=$(mktemp -d "$base/negative.XXXXXX")
git archive HEAD:projects/yaarian | tar -x -C "$dir"
cd "$dir"
sed -i '/^  esbuild: false$/d' pnpm-workspace.yaml
grep -q '^ignoreScripts: true ' pnpm-workspace.yaml
grep -q '^strictDepBuilds: true ' pnpm-workspace.yaml
if pnpm install --frozen-lockfile; then
  echo 'FAIL T-022 acceptance 6, install succeeded without esbuild decision'
  exit 1
else
  echo 'Confirm failure is specifically an unreviewed dependency build'
fi
