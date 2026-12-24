# T-041 S6a1c: asking never holds up the server

S6a1b built the create. While it waits (for another create, or for an old request that somebody is just ending), it keeps a database connection, and nothing limits the time. This slice gives it both limits.

**Read** as for S6a1b, above all section 8 of the design: step 1 "Then a place", step 3 "One time limit", the point "How long can a create hold others up?", test rows 7 (create), 7b, 7c; `admission.ts`, `auth/replace.ts` (how a registration that replaces an account uses places and a deadline), `budget.ts` (`transactWithin`); F-T-041-1781, 1782 in `data/reviews/t041-s6-design-rev5-opus.json`; 1841 to 1843 in `data/reviews/t041-s5g-opus-r1.json` (main checkout).

**Branch:** new `agent/T-041-s6a1c-waiting` from `d93201ce`.

1. **3 places for each server** (`new Admission(3)`): who gets none waits for one without a connection; a person whom the early snapshot refuses, or a repeat, takes no place.
2. **2 seconds for everything** from the wait for a place to the COMMIT; beyond it 503 `internal`, nothing stored (unless the limit ends in the COMMIT itself; then the same key finds the request).
3. **Tests**, orders forced with locks and seen in `pg_locks` (the probe knows ALL connections, F-T-041-1790): 7 for the create: facts change while it waits for the account key, a talk key, or the asker's old row: the later state counts; 7b; 7c. Each with its named mutant. A shutdown of the server while creates wait: they end, nothing hangs.
4. **Three texts** from the review of the joined trunk: 1841 (README: a closing can wait too), 1842 and 1843 (comments on the maintenance pool and the room sweep).

About 280 lines; past 350 tell me at that moment. CRITICAL. No other change of behaviour. Checks, commands, text (`data/pr-t041-s6a1c-body.md`) and finish as in S6a1b; one full backend suite at the end with the usual look first.
