# T-052 F7 independent account-erasure tests

The tests call the real HTTP handlers, staff decision and report-display code, and the erasing loop's round. All account states are entered through those interfaces. The clock fixtures age only stored timestamps or seed an older or newer line in their own schema. They do not change a system clock. The race fixtures use database locks to prove both operations overlap, and retry with fresh fixtures only if the overlap was missed.

## Pair-writing routes exercised in case 8

| HTTP route | Operation |
| --- | --- |
| `POST /v1/friendships/:id/messages` | Send a message |
| `POST /v1/friend-requests` | Send an introduction and send a poke |
| `POST /v1/friend-requests/:id/actions` | Accept an old request |
| `POST /v1/calls` | Ring a friend |
| `POST /v1/calls/:callId/actions` | Accept an old call |
| `POST /v1/calls/:callId/token` | Ask for a room token |
| `PUT /v1/friendships/:id/call-consent` | Enable consent |
| `PUT /v2/friendships/:id/call-consent` | Enable consent |
| `POST /v2/friendships/:id/call-consent/confirm` | Confirm an old offer |
| `PUT /v3/friendships/:id/call-consent` | Enable ordered consent |
| `POST /v3/friendships/:id/call-consent/confirm` | Confirm an old ordered offer |
| `POST /v1/talk-requests` | Ask for a practice call |
| `POST /v1/talk-requests/:id/actions` | Accept an old practice request |

Case 8 covers creation, acceptance, enabling consent and token issuance for the blocked pair. The decline and cancel variants on request actions, decline, cancel and end on call actions, consent revocation, and LiveKit webhooks were outside this case. Blocking and reporting have their own cases, and own-account writes do not create a connection between the pair. No open-to-talk writer is implemented in this tree.

## Planted faults

Baseline pushed before planting the faults at `aec4efc54a5965f02ba2b3e020f7b72edcd57f39`. Each fault was loaded with Vitest's file cache disabled, then restored. For case N, `fault-N.loaded` records that the changed module executed and `fault-N.log` records the targeted assertion failure.

| Case | Planted fault | Observed red assertion |
| --- | --- | --- |
| 1 | Count either account's `barred_at` as a permanent ending | The bare suspension lost its messages and opener. |
| 2 | Use the earlier suspension time for a deletion made while suspended | The chat was erased while the deletion was only 47 hours old. |
| 3 | Omit the block time from the report cutoff | L could still report the old call after the block passed 48 hours. |
| 4 | Mark erasure complete without checking for messages again | The injected last message was never observed in an unmarked chat. |
| 5 | Omit the report's evidence text | The report that had already read the message returned `500 internal` instead of `204`. |
| 6 | Use the database clock directly for the cutoff | A rollback reopened reporting and returned `204` where the stored line required `404 not_found`. |
| 7 | Limit the returning job to one due candidate | One of the two due chats was still intact after the round. |
| 8 | Skip the block and removed-friendship checks | The message endpoint wrote into the blocked chat. |
| 9 | Delete messages without restricting them to the selected batch | The unrelated chat's HTTP response and stored message rows changed. |
| 10 | Ignore the `off` switch when selecting chats for erasure | The messages and opener were erased in off mode. |

## Verification

The six lock and report race checks passed during concurrent backend typecheck and Yaarian lint.

- Both independent files passed three consecutive runs with one worker and filesystem module caching disabled. Each run passed 22 tests in 38 to 41 seconds. See `green-1.log`, `green-2.log`, and `green-3.log`.
- The shared build, workspace typecheck, Yaarian lint, and Git whitespace check passed.
- Dropped the dedicated loopback database `yaarian_f7_test` and verified it no longer exists.
- The full suite was left for the orchestrator. This file serves as the worker report because the main checkout is read-only.
