#!/usr/bin/env bash
# T-028 slice 1 round-2 (Opus): tests-first check for fix pass 1.
# Run with bash from the repository root of a worktree at e53d958, after npm ci in projects/yaarian.
# (1) the 4ab73b8 tests against the b626fe9 sources must fail (only the fix-pass tests);
# (2) the e53d958 tests against the e53d958 sources must pass.
# Scratch goes under data/s1-r2-opus/ (git-ignored); clean it with agent-scratch-clean afterwards.
set -u
ROOT="$PWD"
NM="$ROOT/projects/yaarian/node_modules"
S="$ROOT/data/s1-r2-opus/tests-first"
mkdir -p "$S"
run() {
  local name="$1" src="$2" test="$3" dir="$S/$1"
  mkdir -p "$dir"
  git archive "$src:projects/yaarian/packages/shared" | tar -x -C "$dir"
  git show "$test:projects/yaarian/packages/shared/src/contracts.test.ts" > "$dir/src/contracts.test.ts"
  ln -sfn "$NM" "$dir/node_modules"
  (cd "$dir" && node_modules/.bin/vitest run > out.log 2>&1)
  echo "$name: exit=$? $(grep -E '^ +Tests ' "$dir/out.log")"
  grep -E '^ +(×|FAIL) ' "$dir/out.log" | sed 's/^ */    /' | sort -u
}
run red-src-b626fe9-tests-4ab73b8 b626fe9 4ab73b8
run green-src-e53d958-tests-e53d958 e53d958 e53d958
