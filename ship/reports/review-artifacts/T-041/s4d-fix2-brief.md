# T-041 S4d, pass 2: a first arrival counts even when nobody could look, and a clean stop

You know this slice; no read-back. The fresh Opus passed it, the fresh Astra did not: `data/reviews/s4d-astra-r1.json` (861 MAJOR) and `s4d-config-astra-r1.json` (862 MAJOR, 863 MINOR), tests in `ship/reports/review-artifacts/T-041/s4d-astra-r1/`; the open MINORs of Opus in `data/reviews/s4d-opus-r2.json` (881, 882) and `s4d-config-opus-r2.json` or the same file (883), all in the main checkout. This is the last pass under D-269; an open MAJOR after it goes to the user. New commits only.

**On `agent/T-041-s4d-occupancy` (from `d6e9ed55`):**
1. **861 (MAJOR, `[ordinary mistake]`).** A is alone from 0 to 21 s. B is allowed in for the first time and stays 8.8 s; both questions in that time fail; B leaves; the next answer shows A alone, and the call ends 100 ms later. The rule was there, but only answers applied it: *being alone begins anew with each person's first arrival.* So an allowed join of somebody whom this call has never seen must itself start the wait again, and must not depend on a later answer. My suggestion, not a rule: in `arrived`, an identity that is not in `seen` goes into `seen` and clears `alone`; the mark for the question under way stays as it is. Look at the case where there is no `watch` yet, and at a room change.
   - A return of somebody already seen still does not start the wait again (843 stays as designed).
   - Take over the reviewer's test "first allowed" with both controls, and `orders.test.ts` with its 4,608 orders, extended by failed questions around a first arrival.
2. **881:** a count that is older than 10 s does not make a call "counting", and the longest run is asked last (the reviewer's trial `trial_881`).
3. **882:** the slow warning also covers passes that end nothing because they last more than 9 s; a named constant with the reason.

**On `agent/T-041-s4d-config` (merge the new head of the first branch, then):**
4. **862 (MAJOR).** `onClose` runs only after Fastify has waited for the requests that are still open; until then the loop keeps asking and could end calls. Stop the loop at the very start of `app.close()` (`preClose`), and await it in the teardown as today. Take over `drain.test.ts` (with `connection: close`). A loop that is just starting while the close begins must not start afterwards.
5. **863, 883:** the README paragraph: what starts the wait again (first arrival, a look with two people, a new room, more than 10 s without an answer); that the check for a slow pass runs before each further end, so a warning can follow an end that was right. The same sentences in the text.

**Checks:** each of the five points broken once on purpose, a test turns red, undone. Occupancy, start, join, sweep, webhook and scan files, typecheck, lint, `bash scripts/check.sh`; independent parts side by side, at most 2 workers. Push each branch once. Text `data/pr-s4d-body.md` up to date, **without any result of a review**. Commands as in D-331; Write and Edit tools for files. A blocked git command: report the code and WAIT. No `git fetch`, no install, no pull request.

Finish with a short message: both heads, lines, which test was red with which breakage, results. Your next task is ready: S5a (`s5a-brief.md`), on top of these heads.
