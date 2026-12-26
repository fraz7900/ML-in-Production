# T-048 A7g: the app's last lines joined, and the points of the A7c/A7d review

App only. **Branch:** `agent/T-048-a7g-app-last` from `39e70e17` (A7f2); merge `15253178` (A7e, the walk with the real React) into it. The merge commit holds only the joining; the walk must be green with A7f's new waits (if a wait makes it slow, use the simulated clock, not a longer limit). Then the points, in commits of their own, what a test can hold first and red.

**Points** (`data/reviews/t048-a7d-opus-r1.json`, `t052-a7c-opus-r1.json` in the main checkout; probes `ship/reports/review-artifacts/T-048/a7cd-opus-r1/`)
1. **F-T-048-508:** the question at the closing of a connection belongs under the one rule: never two askings at once, no first burst beside it. Your numbers again, with this burst.
2. **F-T-048-509 (older):** a connection that is accepted and closed at once counts as refused: the wait grows until a connection has stood for a while (propose the time), and the status question follows the same rule.
3. **F-T-048-507:** in the state "deletion unknown and the key dead" nothing goes on asking by itself; only the person's own tap does.
4. **F-T-048-506:** what lies beneath the delete screen cannot be reached by a screen reader.
5. **F-T-052-321, F-T-048-510:** the two missing tests (the shared Button passes the end of a touch on; all three sentences of the silent registration form).

At most 250 lines without the merge; past 350 stop with the cut (1 to 3 first). Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`; the full app run once at the end. Text `data/pr-t048-a7g-body.md`. If the review of A7f, A7f2 and A7e finds something, I send it to you.
