#!/usr/bin/env bash
# Mutation runner for the T-019.1a review (scratch only). Usage: mut.sh NAME 'perl -0pi -e ...' [test files...]
set -u
ROOT=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1a-review-opus/data/r1a
B=$ROOT/head/projects/yaarian/services/backend
export TMPDIR=$ROOT/tmp YAARIAN_DB_TESTS=1
name=$1; edit=$2; shift 2
files=("$@")
[ ${#files[@]} -eq 0 ] && files=(src/media.test.ts src/room-generation.test.ts)
cp $B/src/rooms/media.ts $ROOT/media.ts.orig
cd $B
eval "$edit"
if diff -q $ROOT/media.ts.orig src/rooms/media.ts >/dev/null && [ "$name" != "noop" ]; then
  echo "[$name] WARNING: edit did not change media.ts"
fi
out=$(npx vitest run "${files[@]}" 2>&1)
cp $ROOT/media.ts.orig src/rooms/media.ts
summary=$(echo "$out" | grep -E '^\s+Tests ' | tail -1)
failed=$(echo "$out" | grep -E '^\s+(×|FAIL)' | sed 's/^ *//' | sort -u | head -8)
echo "[$name] $summary"
[ -n "$failed" ] && echo "$failed"
echo "$out" > $ROOT/mut-$name.log
