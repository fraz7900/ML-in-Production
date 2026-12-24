## T-041 S6c1b: a repeated yes, the other requests of the two, and the late yes

Stacked on `agent/T-041-s6c1a-first-yes` (a8c81629).

### What this brings for users
Nothing yet: practice calls stay switched off and the app has no screen for them.

### What changes
- **A repeated yes** from the session that accepted answers with the same call while it runs, also after a room that was not ready (503, then 200). It takes no lock on the request. Another session, an ended call, or a switched-off, blocked or barred pair gets 409 `conflict`. A second yes that waited for the first gets the same call.
- **The other open requests of the two** end right after the yes, by one pass of the sweep limited to these two people, also when the room is not ready. If that pass fails, the yes is still answered, the word `talk_sweep_failed` is logged, and the timer's sweep comes again.
- **The late yes:** the request's time is judged after its row is locked, and not again after the call was inserted. A yes that was in time makes its call although it commits after the end.
- **A request deleted under a yes:** if the row is gone when the yes locks it (ended requests are deleted later, another slice), the reply is 404 `not_found`, as for an unknown id.
- One changed expectation on purpose: in S6c1a a second yes answered 409; it now answers the same call.

### Tests and the fault that turns each red
All in `talk/accept.test.ts`. Each fault was planted alone while the module loads; no source file was changed.

| Promise | Test | Planted fault |
|---|---|---|
| a repeat answers the same call | "answers 503 while the room is not ready…", "repeats a yes while somebody holds the row" | an accepted request is a conflict again |
| a second yes that waited gets the same call | "answers a second yes that waited for the row with the same call" | the accepted row is a conflict inside the transaction |
| a repeat locks no request | "repeats a yes while somebody holds the row" | the repeat takes the row lock |
| only the session that accepted | "refuses a repeat from another session" | any session is allowed |
| not once it is switched off | "refuses a repeat after practice calls were switched off" | the rule's answer is ignored |
| not after the call ended | "refuses a repeat after the call has ended" | the live-call filter **and** the rule's answer are removed (either one alone still refuses) |
| a repeat makes the room that is missing | "answers 503 while the room is not ready…" | the room is prepared only on the first yes |
| the other requests of the two end | the same test | no sweep; the asker only; the asked only |
| nobody else's requests are touched | the same test | the sweep runs for everybody |
| also when the room is not ready | the same test | the sweep runs only after the 503 check |
| a failed sweep does not fail the yes | "answers the yes although the sweep of the two fails…" | the catch is removed |
| and logs its word | the same test | the word is not logged |
| the time is judged after the row is locked | "judges the time after it has the row" | the time is read before the lock |
| a deleted row answers 404 | "answers 404 when the request is deleted between the plain read and the row lock" | the check for the missing row is removed |
| and not again after the insert | "makes the call of a yes that was in time…", "keeps the time of its first read…" | the time is judged again after the insert |

### How long a yes can hold the request row (F-T-041-2044)
Measured with a second call of one of the two written and never committed, so the insert waits: the yes held the row for **12.05 s**, then answered 500 `internal`; the request stayed `pending` and no call was made. That is the statement limit of the production pool (12 s, `app.ts`). The test harness pools set no such limit, so the measurement set it on the yes's own pool; it used a temporary probe that is not in the tree. Somebody who waits for that row (a cancel, a decline, a block of the pair) waits as long, and a block that waits past its own statement limit answers 500, as the README says.

### Results
- At 73790086: full backend suite 2419 passed, 10 skipped (176 files passed, 1 skipped), with `--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`; `npm run test:e2e` passed.
- After it, one line and its test were added (the 404 above). At the head: `src/talk/`, `src/lock-sites` and `src/accept-marker` 693 passed, lock scan 62 sites and 0 violations; typecheck and lint clean; `bash scripts/check.sh` passed. The full suite and `test:e2e` were not repeated.
- Two tests that had timed out in an earlier run on the S6b2 head (`pr122-astra-504`, `pr139-r3-repro`) pass alone with the 15 s timeouts.

### Limits
- "not after the call ended" is held by two checks, so no single fault shows it.
- That the sweep failed is visible only in the log word; nothing else is retried until the timer's sweep.
- From S6c1a, unchanged: whether the *asker* was busy cannot be told apart from the database's one-live-call rule, which gives the same reply.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
