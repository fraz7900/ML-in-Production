# T-052 F7 independent erasure tests

F7 drives the HTTP application, the staff decision and report display code, and one real round of the erase loop at a time. The isolated PostgreSQL fixtures age the stored chat history and its end together. The clocks on the host and database stay as they are. Existing response expectations are preserved.

## Cases

| Case | Assertion |
| --- | --- |
| 1 | The seven endings give L the same fixed chat, friend-list, message-report, and call-report answers at 47, 49, and 73 hours. D occupies each stored account position for the five endings that read an account-specific timestamp. Both block directions check both viewers through the shared `removed_at` path. Only permanently ended chats are erased. The two block cases seed a stored opener language and interest, respectively, and verify erasure clears both. At 73 hours the reports filed at 47 hours still carry the same copied text and sent time, adjusted for fixture aging. This includes both reporters in each block case and the report filed during suspension. |
| 2 | Lifting a suspension restores the chat and reporting. A later suspension starts a new window, a ban alone preserves the chat, and deletion while suspended is timed from the request. |
| 3 | A block survives a lift and starts its own report window. |
| 4 | A block before, during, or after finalization goes through. The final update checks again for remaining messages. |
| 5 | The report that reads first keeps exact evidence that staff can still see after erasure. An erasing round that starts first refuses the report. A missed overlap caused by the fixture's own lock timeout retries on a fresh fixture, up to three attempts. |
| 6 | A 25-hour rollback freezes erasure and keeps refusals. A 23-hour rollback leaves a 30-hour-old chat intact while an older chat can be erased. A 23-hour forward jump proceeds, and a 25-hour jump waits for `go-on --yes`. |
| 7 | After three days idle, operator confirmation allows a round to erase all due chats and preserve younger ones. A finalization lock on a 60-hour-old chat leaves both the 70-hour-old and 50-hour-old chats free to finish in the same round. |
| 8 | The named routes below cannot add pair state before or after erasure. A live friend ring is ended by the block. A separate accepted call can mint a token before the block and is refused afterwards. |
| 9 | Two concurrent loop rounds erase the due chat without changing the unrelated chat's rows or response. |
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

All 18 story tests passed three consecutive runs. All 12 clock tests, seven ended and hold tests, and 63 lock-site tests passed. Workspace typecheck and Yaarian lint passed.

## Report evidence fault replays

| Fault | Result |
| --- | --- |
| n2. Erasure clears both copied fields | All ten permanent-end variants failed at the new 73-hour evidence assertion. |
| Erasure clears only the copied sent time | The same ten variants failed at the same assertion. The copied text remained present. |

Both suspension-only variants passed each replay. The timestamp-only replay relaxed the check requiring both evidence fields to be null together in the disposable test schemas so the mutation could reach the assertion. Each replay used one worker with the filesystem module cache disabled, recorded module loading, and restored the source in a `finally` block. Logs and markers are in `data/f7e/`.

