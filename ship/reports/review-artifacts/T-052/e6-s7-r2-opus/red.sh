#!/bin/bash
# red.sh <run name>...: the red tests of each run with their messages, the number of green ones per project, and the totals.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t052-s7r2-o
for NAME in "$@"; do
  echo "== $NAME"
  sed 's/\x1b\[[0-9;]*m//g' $NAME.log | grep -A1 -E "^ × " | grep -v "^--" \
    | sed -E 's/last=\[[^]]*\]/last=[..]/; s/src.safety.erase.//; s/T-052 S7: [a-z ]+ > //' | cut -c1-380
  sed 's/\x1b\[[0-9;]*m//g' $NAME.log | grep -E "^ ✓ " | grep -oE "\|[^|]+\|" | sort | uniq -c | sed 's/^/green/'
  sed 's/\x1b\[[0-9;]*m//g' $NAME.log | grep -E "^ +(Test Files|Tests|Duration)"
done
