#!/usr/bin/env bash
# F-T-029-1121 (Opus, PR #147 round 1): join-check.test.ts "postcommit cleanup cannot hold up a committed denial
# indefinitely" became vacuous when lockCleanup moved to FOR NO KEY UPDATE. Its waiter filter still matches only
# 'SELECT id FROM calls%FOR UPDATE%', so `blocked` is always 0 and `.not.toEqual(["waiting", 1])` can never fail.
# Mutant: drop the join check's `detach:` so the postcommit cleanup runs inline and holds up the denial's reply.
#   A) PR head + mutant, test as committed      -> expected PASS (vacuous: the bug is not caught)
#   B) main's FOR UPDATE + mutant, as committed -> expected FAIL (the guard worked before the PR)
#   C) PR head + mutant + NKU filter (patch)    -> expected FAIL (the one-line fix restores the guard)
# Run from the review worktree root after `npm ci --ignore-scripts` and `npm run build:shared` in projects/yaarian.
set -u
head=${1:-1ba3dba28a2c3dae03915e00465b6cb2c53ea66d}
scratch=data/f-t-029-1121
mkdir -p data
mkdir "$scratch"
trap 'agent-scratch-clean "$scratch"' EXIT
git archive "$head" projects/yaarian/services/backend projects/yaarian/tsconfig.base.json | tar -x -C "$scratch"
ln -s "$PWD/projects/yaarian/node_modules" "$scratch/projects/yaarian/node_modules"
be="$scratch/projects/yaarian/services/backend"
sed -i '/detach: (dispatch) => detachCleanup(services, dispatch),/d' "$be/src/rooms/join-check.ts"
run() { (cd "$be" && ../../node_modules/.bin/vitest run src/join-check.test.ts -t "postcommit cleanup cannot hold up" >/dev/null 2>&1) && echo PASS || echo FAIL; }
a=$(run)
sed -i 's/WHERE id = \$1 FOR NO KEY UPDATE", \[callId\]);/WHERE id = $1 FOR UPDATE", [callId]);/' "$be/src/rooms/media.ts"
b=$(run)
git show "$head:projects/yaarian/services/backend/src/rooms/media.ts" > "$be/src/rooms/media.ts"
sed -i "s/AND query LIKE 'SELECT id FROM calls%FOR UPDATE%'\`);/AND query LIKE 'SELECT id FROM calls%FOR NO KEY UPDATE%'\`);/" "$be/src/join-check.test.ts"
c=$(run)
echo "A head+mutant=$a (expect PASS)  B main-mode+mutant=$b (expect FAIL)  C head+mutant+fix=$c (expect FAIL)"
[ "$a" = PASS ] && [ "$b" = FAIL ] && [ "$c" = FAIL ]
