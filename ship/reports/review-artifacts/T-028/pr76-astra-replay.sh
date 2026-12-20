#!/usr/bin/env bash
# From worktree root, after locked install and shared build at 6bc5e81.
set -euo pipefail
root=$PWD/projects/yaarian
s=$PWD/data/t028-pr76
export TMPDIR="$s/temp" npm_config_cache="$s/npm" UV_CACHE_DIR="$s/uv" PRE_COMMIT_HOME="$s/pre-commit"
mkdir -p "$TMPDIR"
run=$(mktemp -d "$s/replay.XXXXXXXX")
for ref in 31d0f4a 6bc5e81; do
  dest=$run/$ref
  mkdir "$dest"
  git archive "$ref:projects/yaarian/apps/mobile" | tar -x -C "$dest"
  ln -s "$root/node_modules" "$dest/node_modules"
  result=0
  (cd "$dest" && node_modules/.bin/jest --no-cache --runInBand --runTestsByPath __tests__/apiClient.test.ts --verbose) > "$run/$ref.log" 2>&1 || result=$?
  echo "$ref exit $result"
  grep -E 'versioned|revision in the PUT|Tests:|invalid_response' "$run/$ref.log"
  if [[ "$ref" == 31d0f4a ]]; then
    test "$result" = 1
    grep -q '2 failed' "$run/$ref.log"
    grep -q 'invalid_response' "$run/$ref.log"
  else
    test "$result" = 0
  fi
done
cp "$(dirname "$0")/pr76-astra-consumers.test.ts" "$dest/__tests__/"
(cd "$dest" && node_modules/.bin/jest --no-cache --runInBand --runTestsByPath __tests__/pr76-astra-consumers.test.ts)
