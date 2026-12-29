#!/usr/bin/env bash
# S7 fix pass 2: tc = typecheck, lint, or vitest arguments (files, -c config). Always behind slot b.
set -u
root=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
slot=(flock -w 7000 /tmp/yaarian-tests-b.lock)
date +%T
case "$1" in
  tc) cd "$root" && "${slot[@]}" npm run typecheck ;;
  lint) cd "$root" && "${slot[@]}" node_modules/.bin/eslint . --ignore-pattern 'data/**' ;;
  *) cd "$root/services/backend" && "${slot[@]}" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 "$@" ;;
esac
code=$?
echo "EXIT $code $(date +%T)"
