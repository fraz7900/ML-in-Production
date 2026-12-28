## T-052 S6b1a: the erase loop does every step by itself (mode `all`, still refused at the start)

The loop learns the mode `all`. **Nothing is switched on:** `readConfig` still refuses `ERASING=all`
(`erasing_all_not_built`); S6b2 removes that. `off` and `chats` behave as before.

- **Six kinds of work, equal turns, chats first:** chats, friend requests, consents of ended pairs, their calls,
  profiles, bare friendship rows and the last stamp. One step at a time, one shared time budget.
- **Nobody starves:** each kind keeps its own place from minute to minute; a failing or waiting item goes behind.
  In `all`, each kind with work gets one step per minute even when the time is spent, so a minute can run over by seven
  steps. A second tick never starts while one runs.
- **What is left is asked of the rows** each minute. No step's word marks a pair or an account finished.
- **Errors** of one item give `erase_failed` (at most once a minute, no id, no number) and the next item follows.
- The consent step gets `CONSENT_ERA`. `eraseRequestStep(pool, requestId?)` can be asked for one row.
- The candidate lists are narrowed before the `ended` condition, which is not written a second time.

### Two changes to older tests
- `consent-step.test.ts`, "is due only when the pair ended for good": one added line resets `erase_line` before each
  pair is made. A case before leaves the line a year ahead, and since S3 a friend request behind the line cannot be
  accepted (404). Every case still sets its own line afterwards.
- `consent-step.test.ts`, the guard on callers: the new caller `safety/erase/all-queues.ts` is in both lists.
- `app-wiring.test.ts`: now on its own schema (an app with maintenance on raises the stored consent era for good), and
  covers `all` and the era that is passed on.

### Tests for "nobody starves"
`loop-all.test.ts` has tests for: each kind keeps its place, the kinds share a minute's time, a failing item and a list
that cannot be read do not hold back the rest, a request and a call that must be tried again give `erase_failed`, and
no pause follows an idle question. The test with 200 pairs turns off the idle-in-transaction limit inside its own
holding transaction: the pool's 30 s could end it on a busy machine.

### Not in this slice
S6b1b: the words `erase_late` (pairs, requests, accounts) and `erase_waits_for_room`, with the test that `all` says no
`erase_late` while the clock waits; the cost measurement with `EXPLAIN`, the whole way with a fake clock, stop and two
servers. S6b2: the switch, check/dry-run, the guides.

### Size
465 added lines of this branch's own: `git diff --numstat` from the merge of `769f9c26` and `8c382763` alone to the head
(accepted up to 470, the lines over 400 in tests only). One of the tests: a `not_due` of the consent step counts as
nothing done and never as finished.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
