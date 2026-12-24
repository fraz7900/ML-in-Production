# T-041 S5c2: a block never waits for a held call, and a room repair lets go after 4 seconds

Base: `c7c03b5d` (S5c1). Design: `t041-s5-design.md` section 5, tests 9 and 10.

## Why
A block waited when the row of the running call was held, for example while the server repaired a room that LiveKit answered slowly. The app then said "Couldn't block this person", which was false.

## What changes
- **The block** reads its live call with `FOR UPDATE SKIP LOCKED`. It is stored at once and answers 204. A held row is left to the loop of S5c1, which ends the call. Open talk requests, the friendship and the consent end in the same transaction as before. The block does not wait for the repair itself, but it does wait when another request for the call (a token request, a hang-up, a join check) already waits for the row and so holds the pair key: then it can take about 6 s to be stored, and longer to be answered.
- **Clean-up and repair** of a call that is still live start no new request to LiveKit later than about 4 seconds after the row was taken. The server learns that it has the row only from the database's reply, so it counts from that reply and stops 3.5 s after it (4 s less 0.5 s for a slow reply; F-T-041-1361). The question is asked for every request (probe, remove, list, delete) after its signing, directly before it goes out (F-T-041-1362). A request already on its way is not cut off. An exact rule was not taken: a time noted before the lock statement counts the wait for the row too, and anything better needs a second path for a busy row or one more round trip whose reply can be slow as well. A reply more than 0.5 s late is not covered. The pass then pauses 5 s and counts no attempt, so the alert by attempts comes no sooner; the alert by age is unchanged. Nothing changes for ended calls.

## In between, from the block's commit until the loop's end
- The blocker gets 204 and `block.applied`. No push goes to the other person, and no event about the call. With an open friend request between the two (practice call) they do get `friend.request.updated` at once (`cancelled` or `declined`), seconds before the call ends, while GET still reads `accepted`; their chat and a new call to the blocker answer 404 meanwhile.
- The call still counts for the blocker: until the loop has ended it, their own call to somebody else answers 409.
- A join of a practice call is refused.
- The later end reads as a hang-up, a cancel or a decline.
- **The token and the accept need S5b**, which is not in this base: here the token request still waits for the held row. The case is in `calls-held-row.test.ts` and shows as skipped. To switch it on, set `S5B_MERGED = true` there after the merge. On a throwaway merge of this branch with `c0be3fae` it passed, with the ending, loop and lock-scan files (444 tests).

## Which order the row lock protects (F-T-041-1105)
The block beside **the ring sweep**: the sweep holds the row and no pair key. With the row lock of the block taken away, the first test fails. The test beside a **waiting hang-up is a guard only**: the hang-up holds the pair key, so the block waits for that key and never reaches the row.

## The price
A repair needs up to five answers in a row. With answers slower than about 1.2 s it never reaches `DeleteRoom` and starts again after each pause; the token stays 503, the age alert is raised, and the call ends by the 30-second loop or by hand (accepted in design section 5). A hang-up that waits for the same row can take about 6 s.

## Known limit, not repaired here (F-T-041-1364, older than this slice)
A token request for the pair's previous, ended call takes the pair key and can wait behind that old call's clean-up, which has no time limit. A block of the new call can then be held up for about 10 s (measured: 9.5 s). It is on the list before calls are switched on.

## Small points of the S5c1 review
- **1221:** the list query reads the live calls first. Same rows as before in 520 comparisons on random data (2,322 rows). With 40,000 ended and 100 live calls, median of 7 runs:

| | before | after |
|---|---|---|
| list | 12.3 ms, 42,233 buffers, `calls_pkey` scan, 40,000 rows removed | 1.9 ms, 1,813 buffers, bitmap scan of the live calls |
| one call | 0.7 ms, `calls_id_kind_key` | 0.7 ms, `calls_id_kind_key` |

- **1222:** the README says 25 calls a pass (500 take about a minute), about 20 s for a call under repair, and that a block does not wait for the repair.
- **1223:** tests for two passes at once, a close that does not wait (in the loop and in the app) and a missing switch row. Each of the four breakages turns one red.
- **1225:** tests A3 and A4 of section 6 in `finish-on-ineligibility.md` ask for the new end.

## Tests
- `calls-held-row.test.ts` (new): the two forced orders; a held row for an accepted call and for a ring blocked from each side; test 9 (a) and (b) with the real LiveKit client against a slow fake server; the question before every request; no attempt and a pause; both alerts; an ended call's close.
- `calls-end-races.test.ts` (test 10): the block rounds now start staggered, have one loop pass after each round, and the clean-up's close takes 20 ms. In one counted run 9 of 100 block rounds left the call to the loop.
- Breakages that each turn a test red: no `SKIP LOCKED`; no row lock; no 4-second rule; the rule for ended calls too; the pause counted; no pause; the question missing before the repair's probe, the pending probe, a remove, a delete or a list; a swallowed cut-off in the confirming list; `close` not given the question by the clean-up or by the repair; a cut-off repair counted.
- The limit: `DeleteRoom` does not go out when the database's reply or the signing is 600 ms late (both red before); for a stale room, a whole close and a pending create, a request signed 3,499 ms after the reply goes out and one signed 3,500 ms after it does not. With the limit raised by 0.5 s, or the question asked before the signing, these go red.
- The held accepted call now rings, waits for the ring's push and only then accepts (F-T-041-1363).
- **A flake found and fixed** in the first test of this slice: the ring is delivered after the reply and locks the call row, so the sweep could skip it. The test now waits for the ring's push. With the delivery made to hold the row for 0.5 s, the test fails without that wait and passes with it.

## The same race in other tests (for the T-047 slice)
A ring made through the route holds its row for a moment after the reply. The test files that call `expireRingingCalls` themselves:
- `calls-end-races.test.ts`, writer "the ring sweep": affected. It runs the sweep once, so the sweep can skip the row; the block then ends the ring and the round still passes, without having raced the sweep.
- `one-live-call.test.ts` (ring expiry by sweep): not affected, it repeats the sweep until the ring is expired.
- `ring-sweep.test.ts`: not affected, its rings are inserted by SQL and nothing delivers them.

Tests that only rely on the app's own sweep timer were not checked; the timer repeats.

## Search of `projects/yaarian/scripts`
Nothing changes. `e2e-consent-call.ts` reads the call as `ended` right after a block, which still holds unless a room repair has the row at that moment.

## Checks at `ffc40030`
- Full backend suite (`--maxWorkers=3`, 15 s timeouts): 154 files passed and 1 skipped, 1,847 tests passed and 11 skipped.
- `npm run test:e2e`: every step passes with line 225 of `e2e-consent-call.ts` set to `hangup` for the run. That change is not committed: on this base the line still waits for `ended`, and S5b corrects it.
- `npm run typecheck`, `npm run lint` and `bash scripts/check.sh`: clean.

## Dependencies
None.
