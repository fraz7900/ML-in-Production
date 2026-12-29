#!/usr/bin/env bash
# Each S7 slice alone: typecheck, lint, the source-reading tests, and for s7c the model test.
set -u
top=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test

check() {
  cd "$top" && git switch -q --detach "$1" || { echo "RESULT $2 switch=FAILED"; return 1; }
  echo "==== $2 $(git rev-parse HEAD)"
  git status --short
  cd "$top/projects/yaarian" || return 1
  npm run typecheck
  echo "RESULT $2 typecheck=$?"
  node_modules/.bin/eslint . --ignore-pattern 'data/**'
  echo "RESULT $2 lint=$?"
  cd "$top/projects/yaarian/services/backend" || return 1
  local tests
  mapfile -t tests < <(grep -rlE "readdirSync|readFileSync|readdir\(|readFile\(" src --include=*.test.ts)
  if [ "$2" = s7c ]; then tests+=(src/safety/erase/s7-model.test.ts); fi
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 "${tests[@]}"
  echo "RESULT $2 tests=$?"
}

check 0e9d0248a9fdacdbf2e4fc8d9f4d84db9b7071af s7a
check ca1491123b0bf147a3dab4b7209977e3bdd6072b s7b
check 8f317125dacd22212631e2e9d3ecb394515c41e1 s7c

cd "$top" && git switch -q agent/T-052-s7-worlds
echo "RESULT end $(git rev-parse --abbrev-ref HEAD) $(git rev-parse HEAD)"
