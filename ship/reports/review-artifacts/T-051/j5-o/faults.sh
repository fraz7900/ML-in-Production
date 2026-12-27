#!/bin/bash
# usage: faults.sh <test file> <fault>...   One fault after the other, module cache off; the mark says it was loaded.
cd "$(dirname "$0")/../.." || exit 1
export YAARIAN_TEST_DATABASE=yaarian_j5o_test
file=$1; shift
for fault in "$@"; do
  before=$(grep -c "^$fault " data/j5-o/marks.txt 2>/dev/null)
  if [ "$fault" = none ]; then unset J5O_FAULT; else export J5O_FAULT=$fault; fi
  out=$(timeout 100 node projects/yaarian/node_modules/vitest/vitest.mjs run --config data/j5-o/vitest.config.mjs $file 2>&1)
  after=$(grep -c "^$fault " data/j5-o/marks.txt 2>/dev/null)
  echo "== $fault | loaded: ${before:-0} -> ${after:-0} |$(printf '%s\n' "$out" | grep -E '^ +Tests ')"
  printf '%s\n' "$out" | grep -E '^ +(×|FAIL)|AssertionError|^Error' | head -4
done
