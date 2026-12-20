#!/usr/bin/env bash
# T-014 Backend A (PR #91, head 58b9203), Opus second review: mutation runner.
# Usage, from the repo root of a worktree at 58b9203 with the local stack up:
#   bash ba-opus-mutate.sh <name> <file relative to services/backend> '<perl -0 substitution>'
# Applies one mutant, runs src/accept-marker.test.ts, restores the file with git checkout.
set -u
cd "$(git rev-parse --show-toplevel)/projects/yaarian/services/backend"
name=$1; file=$2; expr=$3
before=$(sha256sum "$file" | cut -c1-16)
perl -0pi -e "$expr" "$file"
after=$(sha256sum "$file" | cut -c1-16)
if [ "$before" = "$after" ]; then echo "$name: NOT APPLIED"; exit 0; fi
out=$(YAARIAN_DB_TESTS=1 npx vitest run src/accept-marker.test.ts 2>&1)
git checkout -- "$file"
echo "$name: $(printf '%s\n' "$out" | grep -E 'Tests ' | tail -1)"

# Mutants run (all 12 killed at 58b9203):
# m1  src/calls/routes.ts           drop the same-session check in the accepted retry branch     -> 5 failed
# m2  src/calls/routes.ts           accepting UPDATE stores NULL instead of the digest            -> 11 failed
# m3  migrations/013_*.sql          drop the clearing trigger                                      -> 5 failed
# m4  src/calls/accept-session.ts   any Call-View value marks the reply                            -> 1 failed
# m5  src/calls/routes.ts           no Cache-Control: private, no-store                            -> 1 failed
# m6  src/calls/routes.ts           no Vary: Call-View                                             -> 1 failed
# m7  src/calls/accept-session.ts   digest not scoped to the call (domain + token hash only)       -> 1 failed
# m8  src/calls/accept-session.ts   NULL stored digest counts as the winner                        -> 1 failed
# m9  migrations/013_*.sql          drop the only-while-accepted CHECK                             -> 1 failed
# m10 migrations/013_*.sql          trigger clears only on exit to 'ended'                         -> 1 failed
# m11 src/calls/accept-session.ts   marker added in every state                                    -> 4 failed
# m12 src/calls/accept-session.ts   store the raw session token hash instead of the digest         -> 1 failed
