## T-048: the findings of the S3b review (F-T-048-161 to 164, 166)

Branch `agent/T-048-s4b-s3b-findings`, one commit on top of S4 (`bba7ef9c`).

| Finding | What changed |
|---|---|
| 161 | New test: with both slots on the key, a third replacement gives up after its own time, while the two still wait. |
| 162 | The sweep test also counts the events: the expired request is not ended or announced a second time. |
| 163 | The eight waits of a parked replacement in `replace.test.ts` name who holds the lock, so another suite holding `(0, 0)` cannot satisfy them: six tests named in the review, and two more of the same form. Other waits in the file (renewal, sign-out, the slot checks) do not name a holder (F-T-048-222). |
| 164 | A closing tells only the other person. `requestUpdated`, the one place that picks the recipients (held requests too), takes the closed account. |
| 166 | The scan refuses every exclusive two-int key outside `lockPairKeys`, `lockCallKey`, `lockNoticeKey` and `lockAccountForStatus`, however it is written. The literal `(0, 0)` stays where the rules placed it, in `auth/replace.ts`; a key written `(0, x)` stays with the older rules. |

Not here: 165 and 167.

Because of 164 the sentence in the S3b text about lost events changes: a closing now queues one job for each request, not two, so the queue of 256 is reached at about 256 pending requests, not 128.

### Changed existing tests
| Test | Old | New | Why |
|---|---|---|---|
| "waits for the sweep that lets requests run out, and ends the rest" | compares the two statuses; one sender could be anybody | keeps that, and expects exactly one event, for the open request, to its sender | 162, 164 |
| Eight tests that park a replacement | any lock wait | a wait on the named holder | 163 |
| The scan's "rejects %s" | seven cases | four more | 166 |

### Checks

At `ad974aec`:
- Full backend suite (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`): 142 test files passed, 1 skipped (`webhook-stack.test.ts` needs `YAARIAN_WEBHOOK_STACK`); 1603 tests passed, 10 skipped, 0 failed.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- With the reviewer's `hold-key.mjs` holding `(0, 0)` beside it, `replace.test.ts` passes (31 of 31).
- Red before the code: the sweep test (the closed account was told too) and the four new scan cases.
- Deliberate breakages that turn a test red: the wait for a slot without the deadline (161); no `FOR UPDATE` in `endRequestsOf` (162); the closed account told again (164).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
