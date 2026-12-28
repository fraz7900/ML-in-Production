# T-052 T1 — Refuse ended friendships before taking the pair key

Chat, all versions of per-friend consent, and friend-call creation check the open friendship without a lock and check it again under the existing keys. A friendship, call or account row that disappears during a wait yields `404 not_found`. A consent row that is missing while its friendship is still open is our own fault and yields `500 internal`. The v3 consent routes release the same replies on their two-second schedule. Call actions preserve their replies when the call row is present.

Base `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`. Round 1: red tests `f68e09ed`, backend change `666254a3`, test-only F-T-051-790 repair `8db07ae8`. Fix pass 1: red tests `14c96b68`, repair `09bc5e81` (branch head).

## Fix pass 1

| Finding | What changed |
| --- | --- |
| F-T-052-961 | The read-only snapshot of `POST /v1/calls` no longer calls `checkedFriendship`. `decideRing` gives the same 404 and 401 in one statement. The checks after the media probe and under the keys stay. |
| F-T-052-970, 971 | Tests only. The accept tests wait until the ring's own delivery is done before the lock is taken, and `withoutWait` counts only advisory-lock waits of this suite. |
| F-T-052-1001 | **An old fault, repaired here.** A call deleted while the last `terminalAction` waited for its row got 409. It now gets 404. A terminal call that is still there keeps its reply. |
| F-T-052-972 | One helper, `consentRow` in `consent/facts.ts`, for every consent row the database makes with its friendship: 500 `internal` again. No new read, wait or lock: each place runs after the friendship was read as open under the pair keys. |
| F-T-052-973 | Tests only, for the catch of the accepted-call loop and the two new exits of `lockCall`. No log line for a passed-over call: the loop has no fixed-code log. |
| F-T-052-974 | The eight S4 consent cases are renamed to say that the check under the key refuses the ended friendship first. |

**One reply differs from the base.** At the `pair_notice` update of the old consent PUT, the base did not fail: its `!` only silenced the type checker, so it answered 200 and saved the switch. It now answers 500 and saves nothing, as the fix brief asks. Every friendship gets its `pair_notice` row from a database trigger, so no request path is known to reach this.

## Replies on the base and with T1

In the table, **404** means exactly `404 {"error":"not_found"}`. Every cell gives base → T1. The serial measurements of round 1 recorded all 55 replies and matched every status and body. The fifteen v3 replies ranged from 2,000 to 2,003 ms on the base and from 2,001 to 2,004 ms with T1. Fix pass 1 did not repeat the serial measurements. The ordinary regression still asserts every status and body, and batches up to four v3 requests from distinct viewers to avoid the per-account admission limit.

| Route | Stranger | Unknown ID | Blocked | Unfriended | Closed account |
| --- | --- | --- | --- | --- | --- |
| Chat GET | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Chat POST | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v1 GET | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v1 PUT | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v2 GET | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v2 PUT | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v2 confirm | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v3 GET | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v3 PUT | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Consent v3 confirm | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |
| Friend call create | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 | 404 → 404 |

The account closes through `DELETE /v1/account`, the block through `POST /v1/blocks`. The base has the T-027 unfriend contract and no registered unfriend route, so the test sets `friendships.removed_at` to model a removed friendship.

| Callee accepts | Base | T1 |
| --- | --- | --- |
| After caller cancels via the actions route | `409 {"error":"conflict"}` | `409 {"error":"conflict"}` |
| After caller blocks via the block route | `409 {"error":"conflict"}` | `409 {"error":"conflict"}` |
| On a live ring after the friendship is marked removed | `409 {"error":"not_accepted"}` | `409 {"error":"not_accepted"}` |
| The call is deleted during a wait | `409 {"error":"conflict"}` | `404 {"error":"not_found"}` |

## Rows read after a wait

| Place | Result if the row is gone, or guarantee |
| --- | --- |
| `friends.ts`, base line 132, `checkedFriendship` | Can be missing. 404 after the pair key as well as before it. Shared by chat, consent, and call creation. |
| `consent/confirmation.ts`, `confirmOffer` | Can be missing. 404 if the locked friendship read returns no row. |
| `consent/facts.ts`, `pairFacts` | Can be missing. 404 if the legacy reply has no friendship row. |
| `consent/routes.ts`, legacy mutual rise (`pair_notice`) | Not missing on an open friendship unless something of ours is wrong: 500. An ended or gone friendship was refused with 404 before. |
| `consent/v3.ts`, `ownGeneration`, `mintFacts`, `confirmOrdered` | The same: a missing owner row is 500. `bothToggles` always returns one row because it projects two scalar `EXISTS` expressions with no outer `FROM`. |
| `consent/ordering.ts`, `loadOrderedConsent` and `decideOrderedConsent` | The same: a missing owner on the lookup or the update is 500. `recordReplySeen` projects scalar expressions with no outer `FROM` and therefore always returns one row. |
| `consent/warmup.ts`, line 13 | Cannot be missing because the outer SELECT always returns one scalar row and migration 020 returns false when the friendship is gone. |
| `consent/era.ts`, lines 111, 117, and 134 | Cannot be removed by pair erasure because migration 019 seeds the settings singleton and the era barrier updates that row in place. |
| `calls/routes.ts`, `lockCall` and `ringEligibility` | Can be missing. REST callers receive 404 for a vanished call, friendship, or account. A live-only lookup still uses the existing terminal path if the call is present and terminal. |
| `calls/routes.ts`, last `terminalAction` of the actions route | Can be missing. 404: terminal states never change back, so no row means the call is gone. |
| `calls/routes.ts`, `settleRoomProvisioning` | The room-ready update has the existing call row locked throughout and uses its primary key after settling the claimed reservation. |

### Other callers of `lockCall`

- Room token issuance uses the guarded REST path. Its account access follows the check that both locked call participants are present. Its room-generation reread and participant mapping operate on the already locked call.
- `prepareRoom` and provisioning settlement receive a controlled 404 if the call disappears. The accepted-call sweep catches that precise missing-row result and continues with the other calls.
- `must-end`, ringing delivery, and the occupancy sweep use the internal live-only path and skip a vanished call or relationship. The ring expiry pass has its own query for rows to expire.
- The room webhook continues to use its existing failure and retry path for a missing call, with a controlled 404 replacing the possible missing-row crash. The talk accept caller shares the missing-call guard.

## Verification

The real PostgreSQL tests cover open-pair waits, ended-pair refusals while the test holds the exclusive pair key, deletion during a wait for all eleven routes, and the S4 case where the ended friendship stays and all consent rows go. A friend-call creation test closes the pair during the media probe and checks that the next read refuses it before the pair lock. The legacy-rise test repair is a separate test-only commit.

At fix pass 1 (`09bc5e81`):

- `src/calls*`, `src/consent*`, `src/consent/**`, `src/auth/**`, `src/safety/**`, `src/lock-sites*` and `src/t1-ended-pair.test.ts`, at most 2 workers: 86 files passed, 1,477 tests passed, 3 skipped. The lock scan reports 72 lock sites and 0 violations, with no new exception.
- Workspace typecheck, lint and `git diff --check` passed. The full backend suite, full M1 run and repo-wide check were not run.

At round 1 (`8db07ae8`): the forced F-T-051-790 case counted two statements before the repair and passed after it. The extra statement on the base was the unrelated `COMMIT`. After repair, an injected second read still failed the one-statement assertion.

### Which tests are red where

- **Red on the base, green now (27 of the 41 T1 tests):** ten "waits for an open pair and skips the key" cases (all routes but call create), the media-probe case, the eleven "vanishes during the wait" cases, the vanishing accept, the final terminal wait, the v1 PUT missing-consent case, the live-only lock and the reconciliation case.
- **Green on the base too (14):** the two reply tables, the call-create open-pair case, the eight S4 consent cases, the v3 GET and v3 PUT missing-consent cases (the base answered 500 there) and the suspension-after-wait case. These guard behaviour that must not change.
- **Red on the round-1 head `8db07ae8`, green now:** the final terminal wait (409), the three missing-consent cases (404), and five cases of `auth/suspended.test.ts` for `calls/routes.ts#2` (F-T-052-961; that file is unchanged).

The base run takes the eight production files of round 1 from the base in memory. `suspended.test.ts` reads line numbers from disk, so its results in that run mean nothing and are not counted.

### Faults planted in fix pass 1

One at a time, in memory, `--no-fsModuleCache`, each with a `LOADED` marker (`data/t052-t1/fix1-<name>.log`).

| Planted fault | Red test | Message |
| --- | --- | --- |
| 961: `checkedFriendship` put back into the first snapshot | `suspended.test.ts`, `calls/routes.ts#2`, 5 cases | `expected 'Error: unauthorized\n    at checkedFr…' to contain 'calls/routes.ts:498'` |
| `!live` taken out of `lockCall` | reconciliation skips a vanished first call | `TypeError: Cannot destructure property 'call' of '(intermediate value)' as it is undefined.` |
| Early `undefined` for jobs taken out of `lockCall` | an internal live-only lock skips a call already gone | `promise rejected "Error: not_found { status: 404, …(3) }" instead of resolving` |
| 1001: the 409 put back | the final terminal row wait loses the call | `expected [ 409, '{"error":"conflict"}' ] to deeply equal [ 404, '{"error":"not_found"}' ]` |
| 972: 404 in `consentRow` | the three missing-consent cases | `expected [ 404, '{"error":"not_found"}' ] to deeply equal [ 500, '{"error":"internal"}' ]` |
| `catchGone` | reconciliation skips a vanished first call | `Error: not_found` |
| `catchAll` | the same | `promise resolved "undefined" instead of rejecting` |
| `own404` | rechecks the viewer's suspension after the pair wait | `expected [ 404, '{"error":"not_found"}' ] to deeply equal [ 403, '{"error":"suspended"}' ]` |
| The viewer's missing-row branch of `lockCall` taken out (round 1's `gone`), with the 1001 409 put back | the call vanishes during the wait | `expected [ 409, '{"error":"conflict"}' ] to deeply equal [ 404, '{"error":"not_found"}' ]` |

The viewer's branch of `lockCall` **alone** can be taken out and that last test stays green: since the 1001 repair, the actions route gives the same 404 further down. The branch is not dead: the repeated talk accept would answer differently without it, and no T1 test covers that caller.

### Vanishing-call proof (F-T-052-970)

`accept answers 404 when the call vanishes during the wait`, 25 times each. A second load is the whole T1 file, five times over, in a second database.

| Code | Alone | Beside the second load |
| --- | --- | --- |
| Base | 25 red, all 409 | 25 red, all 409 |
| Head | 25 green | 25 green, twice |

### Faults planted in round 1

Each fault log contains a `LOADED` marker from the Vitest transform and the failing assertion. All changes for these runs were in memory.

| Planted fault | Test that failed | Vitest assertion | Log |
| --- | --- | --- | --- |
| Omit unlocked check on chat GET | Chat GET waits for an open pair and skips the key for an ended pair | Expected `'waited'` to deeply equal `[404, '{"error":"not_found"}']` | `chat.log` |
| Omit unlocked check on legacy v1 PUT | v1 PUT waits for an open pair and skips the key for an ended pair | Expected `'waited'` to deeply equal `[404, '{"error":"not_found"}']` | `legacy.log` |
| Omit unlocked check on v3 GET | v3 GET waits for an open pair and skips the key for an ended pair | Expected `'waited'` to deeply equal `[404, '{"error":"not_found"}']` | `v3.log` |
| Omit call creation's check after the media probe | Call create skips the key when the pair ends during the media probe | Expected `'waited'` to deeply equal `[404, '{"error":"not_found"}']` | `create.log` |
| Restore `row!` in `checkedFriendship` | Chat GET answers 404 when its friendship vanishes during the wait | Expected `[500, '{"error":"internal"}']` to deeply equal `[404, '{"error":"not_found"}']` | `row.log` |
| Move the legacy check inside the exclusive key | v2 PUT waits for an open pair and skips the key for an ended pair | Expected `'waited'` to deeply equal `[404, '{"error":"not_found"}']` | `inside.log` |
| Add a second read to the legacy rise authorizer | Legacy rise authorizer reads both toggles and both stamps in one statement | Expected length 1, got 4 | `forced-mutant.log` |

🤖 Generated with [Claude Code](https://claude.com/claude-code)
