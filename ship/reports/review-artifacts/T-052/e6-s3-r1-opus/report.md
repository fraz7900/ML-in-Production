# T-052 E6 S3, Opus second review, round 1: PASS

Head `8c3827630bce837a49372b9af74244a0473169e6`, base `ef0b726af9203f2bae7fdfe6f66ea7a8c257c91e`. No BLOCKER, no MAJOR.

- F-T-052-1440 MINOR: no test holds the silence about an unknown request after a staff decision, a block or a closing. The code is right.
- F-T-052-1441 MINOR: no test holds the status comparison under the lock. The code is right.
- F-T-052-1442 MINOR: the step beside other writers, and killed in between, is proven only in scratch, not in the repository.
- F-T-052-1443 MINOR: with the line more than 14 days ahead of the clock a new request is unknown at once. Not reachable in ordinary running.

## Answers
1. **Unknown everywhere.** Lists, both looks of the action and the staff read use the one condition. 576 answers (4 statuses, held or not, sender, recipient, stranger, nobody, suspended, signed out, 6 bodies) equal those for an id that never existed, in status, body and headers. Discovery, `shown`, line blocks and the making of a request ask the clock and `pending`: right, because a request past the line is also past its end, except in 1443. `accountUsage` still counts an unknown request on purpose.
2. **`used` never falls.** Two equal worlds, one erased: 250 random groups of four, 608 steps, 1,608 comparisons, also after closing, profile save and profile erasing. All equal, answer and number. Reading the mark without a lock is safe: a stored mark never falls, `held` never changes, a closed account never opens again, and the only thing that could add evidence, the status of this request, is compared under its lock. 11 writers in 8 gaps for 3 statuses (264 cases): all equal.
3. **Deleting too much.** Line missing, behind, standing still or ahead: nothing goes unless line and clock both say so, asked again in the delete. A new request of the same two has its own id. No table points at `friend_requests`; the builder's test that friendship, opening question and chat stay to the byte is green.
4. **Locks.** The step waits for no row: accounts in id order, then the request, all NOWAIT. Others wait for it for at most its one second. No deadlock in 264 cases. A held oldest request gives `try_again` each time and the younger ones wait. This slice alone does no harm with that, since nothing calls the step. S6 must hand over an id, as S6b1 does, and treat an unexpected error like `try_again`.
5. **Action route.** Same answers, events and lock order for a request before the line. The row is locked before the accounts are read, but that read takes no lock.
6. **Late events.** After three days of standstill the line does not move by itself, so requests that ended meanwhile are still told. Only those already unknown are silent, and the app reads its lists again when it connects.
7. **Lock scan.** 9 changed forms (no NOWAIT, no order, other mode, other condition, second lock, other function, other file) are all red, the real one is clean.
8. **Plan, 100,000 requests.** Step: new index, 0.09 ms. Sweep: still its partial index. Lists: sender and recipient indexes. The map compares the whole definition, so a changed index is red.
9. **Tests.** The assertions since the red commit are not weaker: the plain DELETE became the real step. The changed test in `account-lines.test.ts` still proves F-T-048-31: with the old rewrite in 029 it is red (503 for 204), in the control green. The extra schema only supplies the line, which migration 042 makes later.

## Faults, one at a time, each taken back
Caught (7): accounts not locked; refused lock thrown; youngest first; late at 48 h; accounts always written; first look without the line; the rewrite of F-T-048-31.
Not caught (4): status not compared (red in my gap probe); staff, block and closing tell of an unknown request.
Loaded is proven by a marker in the output or in `loaded.txt`, for the migration by the red result.

## Commands
- `run.sh` with two halves, one worker each: 59 files, 1,097 tests; 74 files, 958 tests. All green, with `app-wiring.test.ts`.
- Backend typecheck and lint: clean.
- `probe.sh` with `answers.mts`, `twins.mts 7 250`, `gaps.mts pending|accepted|declined`, `plans.mts`, `scan.mts`: green. `fault.mjs <name>`: above.
- Logs that do not count: `twins-try1`, `gaps-pending`, `gaps-pending2` (mistakes in my scripts), `gaps-pending3` (8 red from a wrong expectation of mine: the simulated accept came after the delete and changed nothing), `fault-status-not-compared.log` (no marker), `fault-staff-tells-unknown.log` (ran out of time and overlapped with the 029 fault). Each was repeated.

## Not run, not verified
- The whole server suite, `scripts/check.sh`, typecheck and lint of the app and of `packages/shared` (shared was only built).
- Killing the step myself: only the builder's `kill.log` was read.
- The sweep's full UPDATE at 100,000 rows: only its selecting part. The builder's log has the rest.
- The brief's three days of standstill as a running server: answered from the code of the line.
- A warning about 11 error listeners on a database client appears in suite part 2. I did not check whether the base has it too.
- Scratch and both databases are left in place, as you asked.
