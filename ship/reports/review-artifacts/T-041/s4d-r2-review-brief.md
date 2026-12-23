# T-041 S4d (a call with one person in it ends after 30 seconds): second review

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Two objects, one review, **two separate verdicts**:
- **S4d loop:** `aa65f224..d6e9ed55`, above all the new part `dafdbb04..d6e9ed55` (`rooms/occupancy.ts`, the hook in the join check, tests). CRITICAL area `rooms/**`.
- **S4d config:** `d6e9ed55..8a3c91e3` (flag, start rule, wiring, README).
The folder stands at `8a3c91e3` (contains both); packages installed, shared code built. The base `aa65f224` is #206 (both reviews passed at 3849048e, then small points). No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size (about 180 lines without tests) is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-041/`: the design `t041-s4-rooms.md`, sections **4, 5, 6, 7, 8 (S4d), 11**; the briefs `s4d-brief.md`, `s4d-fix0-brief.md`; the text `pr-s4d-body.md`. **D-302**, D-300, D-305, D-318, D-324, **D-346** in `ship/decisions.md`; `docs/join-check.md`, `docs/threat-model.md`, `docs/review-protocol.md`.

- **First review** (fresh Opus): loop FAIL (841 MAJOR, 842 to 847), config PASS (848): `data/reviews/s4d-opus-r1.json`, `s4d-config-opus-r1.json`, tests `s4d-opus-r1/`; brief of the pass `s4d-fix1-brief.md`. **Judge first:** is 841 closed in EVERY order of joins, answers, locks and passes, not only in the four that the author tested? Then 842 to 848. One addition of the author: calls that may be due are asked last; can that starve or reorder anything? Settled: short returns again and again (843) follow the design and are decided before the app learns to rejoin.

## The rule
The server asks LiveKit every 3 seconds who is in the room of each accepted call. When there were fewer than two people for 30 seconds without a break, it ends the call. **It must never end a call in which two people are, or were within those 30 seconds.** An error, a slow answer or no answer is "I do not know".

## Judge
1. **Ending wrongly (the most important point):** find an order of joins, leaves, answers, errors, retries, slow passes, room changes, restarts and lock waits in which a call with two people, or with a second person just allowed in, is ended. Also: one identity listed twice, a person who reconnects, a room of an earlier generation, an answer that belongs to an earlier question, two passes at once.
2. **The time (D-346):** never shorter than 29.75 s seen alone; how long at the most in ordinary operation and with slow answers? Is the counting from the arrival of the first answer to the asking of the last question right in the code?
3. **Not ending at all:** can a call with nobody in it live on until its deadline because of something ordinary (one flaky room, many calls, a warning, a full memory of counts)? What does one bad call do to the others?
4. **Locks and connections:** the order as in `lock-sites.ts`; no question to LiveKit while a lock or a connection is held; at most one connection; the time-out; no deadlock with accept, end, block, join check, clean-up and the ring sweep.
5. **What it writes:** the state, `ended_at`, `end_kind` for practice and friend calls, events and pushes once, both people free afterwards; a call past its deadline is left to `expireCall`.
6. **The flag:** default off; staging and production refuse it while `OCCUPANCY_PROVEN` is false, and demand it afterwards; development and test can use it. Can the loop start by any other way? Does it stop cleanly at the end of the server?
7. **Logs:** fixed codes, no ids, at most once a minute; is `recovered` misleading (the author's own remark)?
8. Do the tests fail when their line is taken out (samples)? Was an existing test weakened? Is the text true?

Known: attendance (S4c), the room rules by kind (S4b, another branch, changes `join-check.ts` too), the ring sweep's own timer (S3c, changes `app.ts` too), the app's words (S4e) are other branches; one server instance is assumed (M1); nothing was tried against a real LiveKit.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. Repeat a time-out by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Results as two JSON files, each `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: both verdicts, findings, what you ran, what you did not verify.
