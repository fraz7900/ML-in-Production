# T-041 S4c: who was in a practice call, and for how long

You know this area. First answer in at most eight lines what in section 3 of the design does not fit the code any more, and how you would do point 4; then STOP until I reply.

- New branch `agent/T-041-s4c-attendance` from `b006ea5a` (S4b; both reviews passed twice over, it does not change any more). CRITICAL area `rooms/**`.
- In the main checkout: the design `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`, sections **3 (all), 5, 7, 8 (S4c 1 to 5 and its mutants)**; `data/reviews/s4b-opus-r2.json` (741 to 744) with tests in `ship/reports/review-artifacts/T-041/s4b-opus-r2/`; D-292, D-299, D-302 in `ship/decisions.md`; `docs/join-check.md`; migration 026 (`call_attendance`).

## Build
1. **The row at an allowed join** of a practice call, in the decision's transaction, in a SAVEPOINT: a row that the table refuses never throws an allowed person out; one fixed log code.
2. **The leave event** closes exactly the row of that call, room and connection, once; the time is never after the call's end. A failing database answers 503, so that LiveKit tries again. A leave never removes anybody and never goes to the inbox.
3. **The last step of the maintenance pass**, database only: rows still open more than 60 s after the call's end become `unknown`, which never counts.
4. **741 to 743**, the log line of a refused join: once for each refusal, whoever decides it (the event itself or the sweep), after the commit, and a test that holds the order.
**Calls between friends write no row, and nothing about them changes** (compare again with your recording).

## Limits
About 310 lines (90 + 220). Not in this slice: the loop (S4d, `dafdbb04`, changes one line in `join-check.ts` and is merged after S4b too), how long rows are kept (a question for the user before practice calls are switched on: say in the text what the table then holds about a person), migrations, `packages/shared/**`, the app.
Red first, then green; each mutant of section 8 for S4c turns a test red. "Unchanged and green" as in section 8. Checks as in S4b. Push once; no pull request; text into `data/pr-s4c-body.md`. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: head, lines, results, open points.
