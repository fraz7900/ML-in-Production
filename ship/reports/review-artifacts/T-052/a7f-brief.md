# T-052 A7f: the small points of the open chat and of the guards

App only. **Branch:** `agent/T-052-a7f-order-and-spread` from the head of A7d. Results in the main checkout: `data/reviews/t052-a7b1-opus-r1.json`, `t052-a7b2-opus-r1.json`; probes with the real React `ship/reports/review-artifacts/T-052/a7b-opus-r1/` (README there). First commit: what a test can hold, red.

1. **F-T-052-287:** profile and search readings have an order as in `RequestsScreen` (`createLatestOnly`): an older answer that comes last changes nothing. **288:** the sentence "no longer available" only for the profile that is on the screen.
2. **290, and the return of many phones:** a return and a reconnection close together are one refresh; an open search reads only the page that is seen (propose what happens to the others); the wait before a reconnection gets a random part, so that a thousand phones do not come back in the same second after a restart of the server. Say your numbers.
3. **289:** a chat that closes beneath a call is said when it is seen, once.
4. **302, 291:** tests that notice the reviewer's seven faults and the two of A7b1, g8 (the call's guard on the phone's clock) and g13 (the shared button no longer passes the beginning of a touch) first.
5. **303 (older):** the one-second guards of a request's card also refuse a touch that began inside them (`practiceCard.ts`, `PracticeReport.tsx`).
**301** should be repaired by A7c already (a dragged touch); prove it with the reviewer's probe.

At most 300 lines with tests; past 400 stop with the cut (1 and 2 first). Every touched screen is drawn once with the real React. Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`. Text `data/pr-t052-a7f-body.md`.
