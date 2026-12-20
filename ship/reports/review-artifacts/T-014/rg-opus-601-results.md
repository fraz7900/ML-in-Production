# F-T-014-601 reproduction (PR #93, head 8b28109)

The script `rg-opus-601-repro.sh head|m14` adds one test temporarily (from `rg-opus-601-repro.py`): s1 accepts, the
friendship's consents are removed while the call stays accepted, then s2 (the losing session) requests a token.
With `m14` it also moves the PR's guard below `roomTokenEligibility` (mutant `rg-opus-mutants/m14-after-eligibility.py`).
Both files are restored afterwards.

- head: loser gets `403 {"error":"not_accepted"}` (test passes).
- m14: winner `403 {"error":"no_mutual_consent"}`, loser `403 {"error":"no_mutual_consent"}`, so the test fails.

The PR's 4 tests and the full `accept-marker.test.ts` (23 tests) pass under m14, so nothing pins the guard's precedence
over eligibility reasons, which the design calls a "generic 403".

Mutation summary (`rg-opus-mutation-results.txt`): m00 (pre-change route) fails exactly the 4 new tests. Killed: m01, m03-m10,
m12. Survivors: m02 (guard on the first attempt only; equivalent, as the author reported: the digest cannot change while the
call stays accepted), m11 (commit flag dropped; equivalent, since nothing is written before the guard), m13 (guard after
the cleanupPending check; equivalent, since cleanupPending is set only on `ended`), m15 (`call.state` instead of
`fresh.state`; only changes the loser's answer on a call that just ended, from 503 or not_accepted to not_accepted),
m14 (this finding).
