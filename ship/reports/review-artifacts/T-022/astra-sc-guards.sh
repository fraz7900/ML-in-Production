#!/usr/bin/env bash
# Run at the repo root after a frozen install with COREPACK_HOME under data/astra-sc.
set -eu
export COREPACK_ENABLE_NETWORK=0
base="$PWD/data/astra-sc"
export COREPACK_HOME="$base/corepack" TMPDIR="$base"
test -d "$COREPACK_HOME/v1/pnpm/11.29.0"
dir=$(mktemp -d "$base/guards.XXXXXX")
errors=0
for caseid in clean scoped hook extra missing default_hook unlocked; do
  mkdir "$dir/$caseid"
  git archive HEAD:projects/yaarian | tar -x -C "$dir/$caseid"
  (
    cd "$dir/$caseid"
    case "$caseid" in
      scoped)
        printf '@babel:registry=https://%s/\n' invalid >> .npmrc
        pnpm config get @babel:registry | grep -q invalid && echo "resolved scoped override";;
      hook)
        echo 'pnpmfile: ./custom.cjs' >>pnpm-workspace.yaml
        echo 'module.exports = { hooks: { readPackage(pkg) { return pkg } } }' >custom.cjs
        pnpm config get pnpmfile | grep -q custom && echo "resolved custom hook";;
      extra) echo '  - "zod@4.6.7"' >>pnpm-workspace.yaml;;
      missing) sed -i '/^  esbuild: false$/d' pnpm-workspace.yaml;;
      default_hook) touch .pnpmfile.cjs;;
      unlocked) echo '  - "missing@1.0.0"' >>pnpm-workspace.yaml;;
    esac
    node scripts/check-pnpm-guards.mjs
  ) && status=0 || status=$?
  echo "$caseid guard exit $status"
  want=1
  if [[ $caseid == clean ]]; then want=0; fi
  if [[ $status != "$want" ]]; then echo "FAIL $caseid expected $want"; errors=$((errors+1)); fi
done
exit "$errors"
