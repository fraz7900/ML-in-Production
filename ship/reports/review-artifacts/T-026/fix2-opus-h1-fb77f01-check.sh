#!/usr/bin/env bash
# T-026 fix-pass-2 Opus check (F-T-026-101 closure, F-T-026-202/203). Run from any checkout of the repo that has
# fe0a420 (PR #57 head), fb77f01 (PR #59 head) and c4e3aea:  bash fix2-opus-h1-fb77f01-check.sh
# Exit 0 = F-T-026-101 is closed (every PR #59 test file that feeds a consent event, reads `checking` or counts reads is
# named in the note, and every shifted clientSync.acceptance line the note cites at fb77f01 has the same text as the
# c4e3aea line round 2 verified). The MINOR notices at the end do not change the exit code.
set -u
NOTE_REV=fe0a420
PR59=fb77f01
BASE=c4e3aea
NOTE=projects/yaarian/docs/revision-design.md
T=projects/yaarian/apps/mobile/__tests__
fail=0
note() { git show "$NOTE_REV:$NOTE"; }

echo "== 1. clientSync.acceptance lines cited at $PR59 equal the $BASE lines round 2 traced"
for r in "186,187:188,189" "451,458:621,628" "470,478:640,648" "491,495:661,665" "503,509:673,679" \
         "555,555:725,725" "560,561:730,731" "582,591:752,761"; do
  a=${r%%:*}; b=${r##*:}
  if diff <(git show "$BASE:$T/clientSync.acceptance.test.ts" | sed -n "${a}p") \
          <(git show "$PR59:$T/clientSync.acceptance.test.ts" | sed -n "${b}p") >/dev/null; then
    echo "   OK  $a -> $b"
  else echo "   BAD $a -> $b"; fail=1; fi
done
if diff <(git show "$BASE:$T/behaviour.test.ts" | sed -n 211,234p) <(git show "$PR59:$T/behaviour.test.ts" | sed -n 213,236p) >/dev/null
then echo "   OK  behaviour 211-234 -> 213-236"; else echo "   BAD behaviour"; fail=1; fi

echo "== 2. every PR #59 test file with an event, a 'checking' read or a read count is named in the note"
for f in $(git diff --name-only --diff-filter=A "$BASE" "$PR59" -- "$T"); do
  b=$(basename "$f" .test.ts)
  hits=$(git show "$PR59:$f" | grep -cE 'onEvent|publish\(|checking|gets\)\.toHaveLength|gets\(\)\)\.toHaveLength')
  [ "$hits" -eq 0 ] && continue
  if note | grep -q "$b"; then echo "   named      $b ($hits lines)"; else echo "   NOT NAMED  $b ($hits lines)"; fail=1; fi
done

echo "== 3. cited lines at $PR59 (expected text)"
show() { echo "-- $1:$2"; git show "$PR59:$1" | sed -n "$2p" | sed 's/^/   /'; }
show "$T/sessionScope.test.ts" "90p;101p;104,105"
show "$T/s2AstraGuards.test.ts" "13p;22,23p;28,29"
show projects/yaarian/apps/mobile/src/sync/resource.ts "54p;115,117p;161,162"

echo "== MINOR notices (do not change the exit code)"
note | sed -n 3p | grep -q "fix pass 1" && echo "   F-T-026-203: status line 3 still says fix pass 1 and cites code only at $BASE; sources omit T-026.2.json / F-T-026-101..102"
note | grep -n "stacked on PR #59" | sed 's/^/   F-T-026-203: heading says /'
note | grep -n "cut from \`main\` once PR #59" | sed 's/^/   F-T-026-203: body says /'
note | sed -n '/^## 9\./,/^## Questions/p' | grep -q "T-023 slice 2\|PR #59" || \
  echo "   F-T-026-202: section 9 has no orchestrator item for the spec deviation (tasks/T-026.md slice 3 and acceptance 3 say 'in T-023 slice 2')"
exit $fail
