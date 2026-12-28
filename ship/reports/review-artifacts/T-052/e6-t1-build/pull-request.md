# T-052 T1 — Refuse ended friendships before taking the pair key

Chat, all versions of per-friend consent, and friend-call creation check the open friendship with an unlocked read and check it again under the existing keys. A required row that disappears during a wait yields `404 not_found`. The v3 consent routes release the same reply on their two-second schedule. Call actions preserve their existing replies when the call row is present.

Base `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`. Red tests `f68e09ed`. Backend change `666254a3`. Test-only F-T-051-790 repair and branch head `8db07ae89f347a52a39a858c05a3db571eba9e9b`.

## Replies on the base and with T1

In the table, **404** means exactly `404 {"error":"not_found"}`. Every cell gives base → T1. The serial measurements recorded all 55 replies and matched every status and body. The fifteen v3 replies ranged from 2,000 to 2,003 ms on the base and from 2,001 to 2,004 ms with T1. The ordinary regression batches up to four v3 requests from distinct viewers to avoid the per-account admission limit.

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

## Rows read after a wait

| Place | Result if the row is gone, or guarantee |
| --- | --- |
| `friends.ts`, base line 132, `checkedFriendship` | Can be missing. 404 after the pair key as well as before it. Shared by chat, consent, and call creation. |
| `consent/confirmation.ts`, `confirmOffer` | Can be missing. 404 if the locked friendship read returns no row. |
| `consent/facts.ts`, `pairFacts` | Can be missing. 404 if the legacy reply has no friendship row. |
| `consent/routes.ts`, legacy mutual rise | Can be missing. 404 if the notice update returns no stamp pair. |
| `consent/v3.ts`, `ownGeneration`, `mintFacts`, `confirmOrdered` | Each can be missing. 404 for a missing owner on those paths. `bothToggles` always returns one row because it projects two scalar `EXISTS` expressions with no outer `FROM`. |
| `consent/ordering.ts`, `loadOrderedConsent` and `decideOrderedConsent` | Can be missing. 404 on a missing owner lookup or owner update. `recordReplySeen` projects scalar expressions with no outer `FROM` and therefore always returns one row. |
| `consent/warmup.ts`, line 13 | Cannot be missing because the outer SELECT always returns one scalar row and migration 020 returns false when the friendship is gone. |
| `consent/era.ts`, lines 111, 117, and 134 | Cannot be removed by pair erasure because migration 019 seeds the settings singleton and the era barrier updates that row in place. |
| `calls/routes.ts`, `lockCall` and `ringEligibility` | Can be missing. REST callers receive 404 for a vanished call, friendship, or account. A live-only lookup still uses the existing terminal path if the call is present and terminal. |
| `calls/routes.ts`, `settleRoomProvisioning` | The room-ready update has the existing call row locked throughout and uses its primary key after settling the claimed reservation. |

### Other callers of `lockCall`

- Room token issuance uses the guarded REST path. Its account access follows the check that both locked call participants are present. Its room-generation reread and participant mapping operate on the already locked call.
- `prepareRoom` and provisioning settlement receive a controlled 404 if the call disappears. The accepted-call sweep catches that precise missing-row result and continues with the other calls.
- `must-end`, ringing delivery, and the occupancy sweep use the internal live-only path and skip a vanished call or relationship. The ring expiry pass has its own query for rows to expire.
- The room webhook continues to use its existing failure and retry path for a missing call, with a controlled 404 replacing the possible missing-row crash. The talk accept caller shares the missing-call guard.

## Verification

The real PostgreSQL tests cover open-pair waits, ended-pair refusals while the test holds the exclusive pair key, deletion during a wait for all eleven routes, and the S4 case where the ended friendship stays and all consent rows go. A friend-call creation test closes the pair during the media probe and checks that the next read refuses it before the pair lock. The legacy-rise test repair is a separate test-only commit.

- The 34 T1 tests passed. The 17 lock-scan files passed with zero violations and no new scan exception.
- Across the 83 selected test files, 1,255 tests passed and three were skipped. The workspace-root run passed 82 files. Its three consent-era startup cases could not spawn their backend-relative `tsx`. The complete consent-era file passed all 27 cases when rerun from the backend directory.
- Yaarian workspace typecheck, lint, and `git diff --check` passed. The full backend suite, full M1 run, and repo-wide check were outside this run.
- The forced F-T-051-790 case counted two statements before the repair and passed after it. The extra statement on the base was the unrelated `COMMIT`. After repair, an injected second read still failed the one-statement assertion.

### Faults planted one at a time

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
