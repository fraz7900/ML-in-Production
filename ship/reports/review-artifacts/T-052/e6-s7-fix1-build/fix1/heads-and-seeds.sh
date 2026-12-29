#!/usr/bin/env bash
# Typecheck at the three lower heads, lint and typecheck at the top, then other seeds. Run behind one lock hold.
set -u
top=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design
cd "$top" || exit 1
[ -z "$(git status --porcelain)" ] || { echo "tree not clean"; exit 1; }
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
for branch in agent/T-052-s7a-model agent/T-052-s7b-world agent/T-052-s7c-test; do
  git switch -q --detach "$branch" || exit 1
  (cd projects/yaarian && npm run typecheck)
  echo "TYPECHECK $branch $(git rev-parse HEAD) $?"
done
git switch -q agent/T-052-s7e-cases || exit 1
(cd projects/yaarian && npm run typecheck)
echo "TYPECHECK top $(git rev-parse HEAD) $?"
(cd projects/yaarian && node_modules/.bin/eslint . --ignore-pattern 'data/**')
echo "LINT top $?"
cd projects/yaarian/services/backend || exit 1
for seed in 18004 7 31 123; do
  start=$(date +%s)
  S7_SEED=$seed ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/erase/s7-model.test.ts
  echo "SEED $seed exit $? in $(($(date +%s) - start)) s"
done
