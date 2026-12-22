#!/usr/bin/env bash
# usage: run.sh VARIANT TEST... ; prints one line per test plus the first assertion diff
set -u
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-168-review-opus/data/pr168-r1b/services/"$1" || exit 2
v=$1; shift
echo "== $v"
YAARIAN_DB_TESTS=1 NO_COLOR=1 ../../node_modules/.bin/vitest run --reporter=verbose --no-file-parallelism "$@" 2>&1 |
  grep -E "✓|×|↓|AssertionError|Tests |Error:|No test" | sort -u | cut -c1-260
