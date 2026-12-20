#!/usr/bin/env bash
# usage: repro601.sh head|m14  (from the worktree root; restores both files afterwards)
set -u
W=$(git rev-parse --show-toplevel)
M=$W/data/t014-93o/mut
T=$W/projects/yaarian/services/backend/src/accept-marker.test.ts
F=$W/projects/yaarian/services/backend/src/rooms/routes.ts
export TMPDIR=$W/data/t014-93o/tmp
python3 -I "$M/repro601.py" "$T"
if [ "$1" = m14 ]; then python3 -I "$M/m14-after-eligibility.py" "$F"; fi
cd "$W/projects/yaarian/services/backend"
YAARIAN_DB_TESTS=1 npx vitest run src/accept-marker.test.ts -t "rg-opus-601" 2>&1 \
  | grep -E "rg-opus-601 (winner|loser)|Tests |AssertionError|^\s+[-+] " | head -20
git -C "$W" checkout -q -- "$T" "$F"
