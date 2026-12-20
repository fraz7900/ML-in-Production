#!/usr/bin/env bash
# T-026 round-2 delta review (Opus), F-T-026-101. Run from any checkout of the repo: bash r2-opus-h1-pr59-check.sh
# Shows that T-023 slice 2 (PR #59, head fb77f01, accepted under D-083, base c4e3aea) changes the code and tests that
# T-026 slice 3 must start from, and adds hint-dependent assertions that the note's H1 list ("these assertions change,
# and nothing else") does not name. Exit 1 = H1 misses at least one of them.
set -u
NOTE_REV=0ef30f5
PR59=fb77f01
NOTE=projects/yaarian/docs/revision-design.md
T=projects/yaarian/apps/mobile/__tests__
missing=0

echo "== T-023 slice 2 (PR #59) touches the files T-026 slice 3 rewrites:"
git diff --stat c4e3aea "$PR59" -- projects/yaarian/apps/mobile/src/sync/resource.ts \
  projects/yaarian/apps/mobile/src/viewmodel/consentSync.ts "$T/clientSync.acceptance.test.ts" "$T/behaviour.test.ts"
echo "== clientSync.acceptance.test.ts hunks (lines after 302 shift; H1 cites 451-591 at c4e3aea):"
git diff -U0 c4e3aea "$PR59" -- "$T/clientSync.acceptance.test.ts" | grep '^@@'

check() { # file line-range description
  echo "-- $1:$2  ($3)"
  git show "$PR59:$T/$1" | sed -n "$2p"
  if git show "$NOTE_REV:$NOTE" | grep -q "$1"; then echo "   named in the note"; else echo "   NOT named in the note or H1"; missing=1; fi
}
echo "== hint-dependent assertions added by PR #59 that change under R1-R6 (event applied by revision, no hint read,"
echo "   'checking' = uncertain only):"
check sessionScope.test.ts 90,106 "event while detached is held as a hint; attach sends a read: gets 2, checking true -> gets 1, server (true,true), checking false"
check s2AstraGuards.test.ts 14,24 "after onEvent the held hint makes checking true -> false under R1/R4"
check s2R2Opus.test.ts 68,87 "finish() takes no hints; R2 says events are 'always offered, even while detached' with no finish/close exception"
check s2Fix1Guards.test.ts 63,73 "finish() takes no hints (same rule)"
echo "== the note still places slice 3 inside T-023 slice 2:"
git show "$NOTE_REV:$NOTE" | grep -n "T-023 slice 2"
exit $missing
