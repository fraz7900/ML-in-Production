# T-052 S5, round 1, fresh Opus: PASS

Head `938cfa68522051c42415e83771f3d740f80777a6`, base `cf570e02fc68e355734e899a37ab659db66f7bc6`. Findings: `result.json` beside this file.

## Findings (all MINOR, new; none fails the gate)

- **F-T-052-1360** `[missing context]` `call-step.ts:9`: a batch of 50 whose reports need more than the second fails with `57014` at every try, because the batch never gets smaller.
- **F-T-052-1361** `[missing context]` `lock-sites.ts:765`: the scan stays green when `lockErasePair` is used in a user's route, or takes a shared or a turned key.
- **F-T-052-1362** `[ordinary mistake]` `call-step.test.ts:130`: no test holds the last DELETE's room check, its count check, or the one-second limit.

## The nine questions

1. **Can it erase a call it must not?** No case found. Friends, only suspended, ended for less than 48 hours, a line that stands still or moves during the step: `not_due`. Another pair of the same person, practice and open calls: kept. A missing line row gives NULL, so not due (by reading). The pair's key alone is enough: it does not keep out an account that closes (A only) or a move of the line. The first can only make a pair due, the second is seen by `due`, which both DELETEs ask again.
2. **Can it take a call that something still works on?** No, tried on real connections in both orders with the real webhook app. A webhook that commits before the last DELETE gives `waits_for_room`; one that commits later takes T3's erased-room path, and the room is closed. A join check parked in LiveKit, a clean-up in the middle of its request and a sweep that has already listed the room: right in each case. The writers of clean-up and provisioning hold the call's row or meet the foreign key.
3. **Can a due call stay for ever?** LiveKit down at the end by end, block, account deletion, decline, cancel and ring run out: `waits_for_room`, and it goes once LiveKit is back. A room creation that died waits until the operator releases it; `waits_for_room` is true there too. The one state that repeats by itself is F-T-052-1360. If one call of a batch gets room work at the last moment, the step answers `waits_for_room` for the whole batch, although the others can go at the next try: S6 must not read that word as final.
4. **Can something come back or fall over?** No. Read, token, accept, decline, cancel, end and report for an erased id give the same 404 as an id that never was, for caller, callee and stranger. Late webhooks: 204. No 5xx.
5. **Locks and waiting.** 40 pairs with two steps, block, report, read, token, end, account deletion and the clean-up of old reports at once: no deadlock error and no 5xx reached a caller. In a forced circle with the clean-up of old reports the step gives way after 250 ms and succeeds at its second try, in both orders. When the second runs out the caller gets a raw `57014`; it can also be only a sum of short waits (six of 200 ms), and then the next run succeeds.
   - **Is "always 57014" reachable with the real limits?** Yes, but only by days of non-stop reporting. There is no limit for each call: 10 reports a minute for each account, and no check for a repeat. In 30 days of retention that is 432,000 by one person or 864,000 by both, and all may name one call. Between 60,000 (863 ms, deleted) and 120,000 reports on a batch the step stops working: about 4 to 8 days for one person, half of that for two.
   - It ends by itself: no new report is possible once the pair is past the line, and reports expire after 30 days, except those that staff preserve.
   - The promise "your calls within 30 days" holds on this machine: by day 30 at most 28,800 reports are left, those which the other person can file in the 48 hours after the deletion. One call with 28,800 goes in 281 ms, with 57,600 in 626 ms. Therefore MINOR. A longer `REPORT_RETENTION_DAYS` or a much slower disk would change this.
   - **What to do:** after `57014` the step tries once more in a new transaction with a batch of 1, and S6 catches what is left for each pair, goes on to the next pair, never counts it as done or as `waits_for_room`, and raises an alert when the same pair keeps failing. A fixed batch of 10 also passes the 120,000 (401 to 725 ms each), but costs every pair five times as many transactions. No batch size helps one call with 150,000 reports.
6. **Size.** 5,000 calls of one pair among 110,000: 100 runs, median 75 ms, longest 187 ms, 7.8 s together. With 20,000 waiting webhooks and 24,000 clean-ups: median 150 to 208 ms, longest 268 ms. The pair's key and the touched reports are held for that time. The plans use indexes, except `livekit_inbox`, which has none on `room_name` and is read whole.
7. **Token door.** 79 answers (24 states of a friend call for caller, callee and stranger, practice live and ended, an unknown id): the same on head and with the base's door, also the calls to LiveKit. The comparison under the lock sees the same fields. Time of a 404, median of two halves with 1,500 turns each: old 3.32 / 3.38, erased 3.12 / 3.17, never 3.16 / 3.25 ms; base: old 5.74 / 5.60, erased 3.82 / 3.78, never 3.80 / 3.82 ms. About 0.2 ms are left of 1.9.
8. **Lock scan.** It would not turn red for most misuse by a later slice (F-T-052-1361). **Smallest guard:** one rule, "the name `lockErasePair` stands only in `db.ts` and `safety/erase/call-step.ts`, and its statement in `db.ts` is `pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))`". Tried: red for each plant that stayed green, green for the real code. Correction to my earlier message: inside the step a key taken after the rows, or not taken, does turn the new inventory test red; I had asked only the S0 rules then.
9. **Tests.** The assertions changed after `b58aaf5e` say as much as before or more. Paths proven only with a planted trigger: `23503` on the two room keys, for which I found no real path (a guard only), and the line that moves between the two DELETEs, which is possible but cannot be timed otherwise. `40P01` and `55P03` also come from a trigger there, but the report circle reaches the new try for real. The kind test removes a constraint that forbids the state.

## Faults, one at a time, on the slice's 15 tests

Each printed `APPLIED <name>` from the changed module, with `--no-fsModuleCache`.

| Fault | Result | Test and message |
| --- | --- | --- |
| `FOR UPDATE` left out | red, 1 of 15 | "rechecks due before deleting any participant ...": `the request never waited` (an Error of the helper, no AssertionError) |
| `ready` left out of the last DELETE | **green** | missing test (F-T-052-1362); my G1 is red: `deleted_batch` 2 instead of `waits_for_room` |
| Pair's key shared | red, 1 of 15 | "takes only this pair's friend calls ...": AssertionError, `deleted_batch` 1 instead of `retry_later` |
| Pair's key not taken | red, 1 of 15 | same test, same AssertionError |
| Due left out of the participants' DELETE | red, 1 of 15 | "rechecks due ...": `participant deletion reached` (raised by the test's trigger, no AssertionError) |
| Due left out of the calls' DELETE | red, 2 of 15 | "handles line ...": AssertionError, `deleted_batch` instead of `not_due`; "rechecks due ...": `call_participants_call_id_fkey` |
| `kind` left out | red, 1 of 15 | "takes only this pair's friend calls ...": AssertionError, the practice and open calls are gone |
| Count check only for "nothing deleted" | **green** | missing test (F-T-052-1362); my G1 is red |
| Total limit of one second left out | **green** | missing test (F-T-052-1362) |
| `23503` of `room_provisioning` left raw | **green** | no missing test: I found no real path to it |
| A released provisioning counts as free | red, 1 of 15 | "waits for live calls ...": AssertionError, `waits_for_room` instead of `deleted_batch` 1 |
| `waits_for_room` said as `nothing_left` | red, 1 of 15 | same test: AssertionError |

## Checks

- Listed backend tests, one worker, `yaarian_t052s5o_test`: 110 files, 1,637 tests passed, exit 0; lock scan 75 sites, 0 violations.
- `tsc --noEmit -p tsconfig.json` in the backend: exit 0. `eslint src` in the backend: exit 0.
- My probes at the head: rooms 17 of 17; token, time, plan, limit, scan and heavy green; repeat: R1 red on purpose (F-T-052-1360).
- Both databases dropped, each with one command. `git status` clean.

## Not verified

- The whole server suite (you run it); typecheck and lint of the other workspaces.
- A real LiveKit server: a stub answered for it. A slower disk than this one.
- S6 itself. The guard of question 8 was tried in my probe, not inside `lock-sites.ts`.
- A missing line row, only read.

## dcg

- `087282`, `heredoc.posix:substitution-unverified`: my inline python edit of `repeat.probe.test.ts`; made with the Edit tool under D-583.
- `542383`, `core.filesystem:redirect-truncate-dynamic-path`: my loop over three faults with a variable in the redirect; run in the plain form that you allowed.
- The exact text of both commands: `blocked-commands.txt`. I pulled it from my transcript with a small script of mine, `blocked.mts`.
