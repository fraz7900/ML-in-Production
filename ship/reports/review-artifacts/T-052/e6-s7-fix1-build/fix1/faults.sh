#!/usr/bin/env bash
# The reviewers' faults against the S7 files of the current checkout. Arguments: names of Astra faults, or o:1,2 (Opus,
# two side by side) against the model test; w:... is the same against the two worlds; "ids" runs against the two worlds.
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/services/backend || exit 1
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7_test
configs=../../../../data/t052-s7/fix1
model=src/safety/erase/s7-model.test.ts
worlds=src/safety/erase/s7-worlds.test.ts
run() { ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 "$@"; echo "EXIT $?"; }
for what in "$@"; do
  echo "=== FAULT $what $(date +%T)"
  case "$what" in
    o:*) S7O_FAULT="${what#o:}" run -c "$configs/opus.config.mjs" "$model" ;;
    w:*) S7O_FAULT="${what#w:}" run -c "$configs/opus.config.mjs" "$worlds" ;;
    c:*) S7O_FAULT="${what#c:}" run -c "$configs/opus.config.mjs" src/safety/erase/s7-cases.test.ts ;;
    ids) S7_FAULT=ids run -c "$configs/astra.config.mjs" "$worlds" ;;
    *) S7_FAULT="$what" run -c "$configs/astra.config.mjs" "$model" ;;
  esac
done
