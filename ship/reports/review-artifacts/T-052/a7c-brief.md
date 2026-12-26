# T-052 A7c: the app's two last lines joined, and the small points of the reviews

App only. **Branch:** `agent/T-052-a7c-app-join` from `b8a857b1`; merge `70df9162` (A7b1, the open chat) into it. Trial merge: one conflict, in `SignedInApp.tsx`. The merge commit holds only the joining. Then the points, in commits of their own.

**What the joining must keep:** A7b1's re-reads at each reconnection and each return; A7b2's covers, elapsed clock and one-time guards; nothing re-read is announced beneath a cover; a chat that closes itself does not take away a cover, a call or the suspended screen.

**Points** (results in the main checkout, `data/reviews/`: `t048-a6a1-opus-r1.json`, `t048-a6a2-`, `t048-a6b-`, `t051-a7-opus-r1.json`; probes `ship/reports/review-artifacts/T-048/a6-opus-r1/`)
1. **F-T-048-477:** a registration that was given up after 10 s must never replace a later account. The best is to break it off; a late 201 that comes all the same is dropped, and its sign-in is ended if that is possible without a new route.
2. **F-T-048-471:** if the status question of the check is lost, it is asked again: at the next return to the app and after further socket failures, without a storm.
3. **F-T-048-476:** a damaged sign-in or a mark of a later build is never a reason to erase in silence: the same screen as for 421 and 422.
4. **F-T-048-466:** nothing starts while a sign-out drains. **478:** the sentence about the visible profile fits a suspended person and one without a profile, or is left out for them.
5. **F-T-051-296:** the list of speakers also sees one that stands outside every cover (`CallLayer`). **297:** one import for each line.
6. From A7b1's own list: a test for the name on the card's report panel, one for a second page of search results, and one for a message that gets a 404. A report that is closed with words still in it: when the person goes, the words stay reachable, or the closing sentence says that they are gone; propose which.
7. From A7b2's own list: a touch that was dragged away leaves nothing behind.

First commit after the merge: what a test can hold, red. At most 350 lines without the merge; past 420 stop with the cut (points 1 to 3 first). Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`; source and tests are changed with the edit tool only; the full app run once at the end. Text `data/pr-t052-a7c-body.md`. Open cases: stop once with options and your recommendation.
