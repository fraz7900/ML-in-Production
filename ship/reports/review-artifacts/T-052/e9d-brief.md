# T-052 E9d: the last points of the deletion in the app (F-T-052-134, 141 to 146)

E9c passed: in 3,000 random orders no deletion was asked for that nobody wanted. These points are left (`data/reviews/t052-e9c-opus-r2.json` in the main checkout, each with its repair; the reviewer tried repairs for 134 and 141 to 144 together: `fix1` in `ship/reports/review-artifacts/T-052/e9c-opus-r2/faults.js`, probes beside it with a real React).

**Branch:** `agent/T-052-e9d-points` from `da8182d6`, then a plain merge of the contract `0351ca8b` (a new sentence says what ends the doubt). The first commit: the reproductions as red tests.
1. **143:** a status "active" or a renewal ends "We don't know" only when it was ASKED at least 30 seconds after the last deletion request was given up (one named constant; the clock comes from outside, as elsewhere).
2. **144:** when our 401 has been heard already, "Not now" ends the sign-in with today's text; no app with a dead key is shown.
3. **142:** between the two requests the screen goes on saying "Deleting your account…"; "We don't know" stands there only when nothing more is asked.
4. **141:** a call that is up when a request ends is on top at once, also after the screen was built anew and after the second request.
5. **134:** a suspension that comes or goes while the screen is there does not make iOS read all of it again: what changed is the one sentence.
6. **145:** the missing tests, each red with the reviewer's fault: above all that the app beneath stays out of a screen reader's reach, and "a held 401 is forgotten" bites again.
7. **146:** the two blanks.
The two older tests that expect an "active" to end the doubt at once get a clock, in a commit that says why. For the third (the reviewer thinks the test's React stand-in draws it wrongly): show which it is before you change it.

About 150 lines with tests; past 250 stop with the cut. App only. Checks, commands and the way to finish as in `e9-brief.md`: files only with your write or edit tool, no heredoc. Text `data/pr-t052-e9d-body.md`.
