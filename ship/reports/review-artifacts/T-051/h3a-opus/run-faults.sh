#!/bin/bash
# Runs the try-out of each named tree at the same time and prints what is not "ok". Usage: run-faults.sh <tree>...
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/h3a-opus || exit 1
one() {
  local out code
  out=$(../../projects/yaarian/node_modules/.bin/tsx "trees/$1/projects/yaarian/scripts/try-server-set.ts" yaarian-backend:t051-h3a 2>&1)
  code=$?
  printf '== %s: exit %s\n%s\n' "$1" "$code" "$(grep -v '^ok ' <<<"$out")"
}
for name in "$@"; do one "$name" & done
wait
