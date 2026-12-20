#!/usr/bin/env bash
# usage: run.sh <name> <python-transform-file>   (transform reads/writes routes.ts)
set -u
W=$(git rev-parse --show-toplevel); F=$W/projects/yaarian/services/backend/src/rooms/routes.ts
export TMPDIR=$W/data/t014-93o/tmp npm_config_cache=$W/data/t014-93o/npm
python3 -I "$2" "$F" || { echo "$1: TRANSFORM FAILED"; git -C "$W" checkout -q -- "$F"; exit 1; }
if git -C "$W" diff --quiet -- "$F"; then echo "$1: NO CHANGE"; exit 1; fi
cd $W/projects/yaarian/services/backend
OUT=$(YAARIAN_DB_TESTS=1 npx vitest run src/accept-marker.test.ts 2>&1)
git -C "$W" checkout -q -- "$F"
echo "$1: $(echo "$OUT" | grep -E '^ +Tests ' | tr -s ' ')"
echo "$OUT" | grep -E '^ +(×|✗|FAIL) ' | sed 's/^/   /' | head -8
