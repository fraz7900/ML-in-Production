#!/bin/bash
# usage: run.sh <backend dir> <test files...>  -- one vitest process per file, serial
D=$1; shift
cd "$D" || exit 2
for f in "$@"; do
  out=$(timeout 580 npx vitest run "$f" 2>&1 | sed 's/\x1b\[[0-9;]*m//g')
  echo "== $f: $(echo "$out" | grep -E '^ +Tests ' | tail -1)"
  echo "$out" | grep -E ' × |FAIL ' | sort -u | head -8
done
