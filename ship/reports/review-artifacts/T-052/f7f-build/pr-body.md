# T-052 F7 independent erasure tests

F7 drives the HTTP application, the staff decision and report display code, and one real round of the erase loop at a time. The isolated PostgreSQL fixtures age the stored chat history and its end together. The clocks on the host and database stay as they are. Existing response expectations are preserved.

## Cases

| Case | Assertion |
| --- | --- |
| 1 | The seven endings give L the same fixed chat, friend-list, message-report, and call-report answers at 47, 49, and 73 hours. Old calls in both directions verify that the report cutoff follows the reported person. D occupies each stored account position for the five endings that read an account-specific timestamp. Both block directions check both viewers through the shared `removed_at` path. Only permanently ended chats are erased. The two block cases seed a stored opener language and interest, respectively, and verify erasure clears both. At 47 hours the copied report time matches the message's exact timestamp. At 73 hours those reports still carry the same copied text and sent time, adjusted for fixture aging. This includes both reporters in each block case and the report filed during suspension. D's open-chat response is checked before the suspension comparison. |
| 2 | Lifting a suspension restores the chat and reporting. The open response used for comparison must contain both sent messages in order. A later suspension starts a new window, a ban alone preserves the chat, and deletion while suspended is timed from the request. |
| 3 | A block survives a lift and starts its own report window. |
| 4 | A block before, during, or after finalization goes through. The final update checks again for remaining messages. |
| 5 | The report that reads first returns 204 and stores exactly one row with the message's text and exact timestamp. Staff can still see the copy after erasure. When erasure is held first, the report is refused, no report row is stored, and the chat remains intact. Every dispatched report is checked even if the overlap ends before it can be proved. Every erase-first round that finishes normally must also leave an erased chat and no report rows before any retry. The fixture retries up to three times and still requires a proved overlap. |
| 6 | A 25-hour rollback freezes erasure and keeps refusals. A 23-hour rollback leaves a 30-hour-old chat intact while an older chat can be erased. A 23-hour forward jump proceeds, and a 25-hour jump waits for `go-on --yes`. |
| 7 | After three days idle, operator confirmation allows a round to erase all due chats and preserve younger ones. A finalization lock on a 60-hour-old chat leaves both the 70-hour-old and 50-hour-old chats free to finish in the same round. |
| 8 | The named routes below cannot add pair state before or after erasure. A live friend ring is ended by the block. A separate accepted call can mint a token before the block and is refused afterwards. |
| 9 | Two concurrent loop rounds erase the due chat without changing the unrelated chat's rows or response. The original response must contain both sent message IDs and texts in order. |
| 10 | Off mode advances the line and refuses old reports while preserving the chat and opener. |

## Case 8 route coverage

| Route | Operation |
| --- | --- |
| `POST /v1/friendships/:id/messages` | Send a message |
| `POST /v1/friend-requests` | Introduce or poke |
| `POST /v1/friend-requests/:id/actions` | Omitted. Accepting the already accepted request was refused while the chat was still open. |
| `POST /v1/calls` | Ring a friend |
| `POST /v1/calls/:callId/actions` | Accept a call that was still ringing when the pair ended |
| `POST /v1/calls/:callId/token` | Request a token for the terminated ring and for the previously accepted call |
| `PUT /v1/friendships/:id/call-consent` | Enable consent |
| `PUT /v2/friendships/:id/call-consent` | Enable consent |
| `POST /v2/friendships/:id/call-consent/confirm` | Confirm a prior offer |
| `PUT /v3/friendships/:id/call-consent` | Enable ordered consent |
| `POST /v3/friendships/:id/call-consent/confirm` | Confirm a prior ordered offer |
| `POST /v1/talk-requests` | Ask for a practice call |
| `POST /v1/talk-requests/:id/actions` | Accept a practice request closed by the block |

Decline and cancel variants, call hang-up, consent revocation, and LiveKit webhooks are outside case 8. A ringing call alone cannot issue a token, so the accepted-call control is the positive comparison for the token route. The tests use in-process HTTP injection and a room-media fixture. Real LiveKit connections, WebSocket visibility, and timing as a way to distinguish the endings remain outside this suite.

## Verification

Before the final check for a completed erase-first round with a missed overlap, all 30 F7 tests passed three consecutive runs in 52.45, 42.99, and 43.78 seconds. All seven ended and hold tests and 63 lock-site tests passed on that text.

On the final test text, all 12 clock tests passed, as did typecheck and lint. The final `lost.raw` replay again failed on the required 404 response, and the source was restored byte for byte.

All 30 final F7 tests passed with one Vitest worker pinned to CPU 0 alongside a CPU load process. The first attempt reached the outer 60-second command cap before reporting a story result. The verbose rerun completed with the existing per-test limits.

| File | Longest individual test on the busy core | Seconds |
| --- | --- | --- |
| `f7-story.test.ts` | Case 8, no pair writes before or after erasure | 13.309 |
| `f7-clock.test.ts` | Case 5, report wins the race with complete evidence or refusal | 2.834 |

Case 8 exercised two consent writers twice, with a two-second wait per write. Those four waits account for eight seconds. The remaining time covers fixture setup and checks across the write routes. Case 8 uses its existing 30-second timeout.

## Fault replays

| Fault | Starting text | Repaired text before the finished-round check |
| --- | --- | --- |
| `lost.raw` returns 204 without a row after the erase-first wait expires | Passed | Failed on the required 404 response |
| `truncated` drops the oldest message from the open-chat response | Passed | Failed the two-message check in cases 2 and 9 |
| `caller` measures the call-report cutoff from the caller | Passed | Failed ten case 1 variants at the call-report cutoff |
| `early` substitutes friendship start for block time | | Failed case 3 at the reopened report window |
| `never` skips message-free chats in the first candidate scan | | Failed the completed-erasure assertions in cases 4 and 7 |
| `suspension` treats suspension as a permanent end | | Failed four variants in cases 1–3 |
| `n2` clears both copied report fields during erasure | | Failed the 73-hour evidence assertion in all ten permanent-end variants |
| A report-first request returns 204 before reaching the held INSERT | | Failed the required stored-evidence assertion on the first attempt, which missed the overlap |

Each fault ran serially with the module cache disabled. The replay logs confirm module loading and source restoration. The wrapper verified product and test files byte for byte after every fault. The `n2` runner’s whole-tree comparison shows the intended test edits, and the wrapper verified that the mutation itself left no changes.

## Case 4 retry audit

- Before finalization, the test verifies the block response, persisted block, and completed erasure without a retry.
- During finalization, every started block has its response and persisted row checked. If the overlap is missed, a follow-up round must complete erasure before the retry.
- After finalization, the test verifies erasure, then the block response and persisted block without a retry.

## Report evidence fault replays from the preceding revision

| Fault | Result |
| --- | --- |
| n2. Erasure clears both copied fields | All ten permanent-end variants failed at the new 73-hour evidence assertion. |
| Erasure clears only the copied sent time | The same ten variants failed at the same assertion. The copied text remained present. |

Both suspension-only variants passed each replay. The timestamp-only replay relaxed the check requiring both evidence fields to be null together in the disposable test schemas so the mutation could reach the assertion.

