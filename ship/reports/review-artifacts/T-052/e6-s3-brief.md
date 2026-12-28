# T-052 E6 part 2, slice S3: friend requests end after 16 days

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, then `e6-design.md` (revision 3a) sections 2, 3, 5 (point 4 and "`used`") and 6 in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/` (it is not in your worktree). Work rules: section "Both" of `e6-s1-t1-brief.md` there, except base, trailer and the one migration allowed below.

**Base:** `git switch -c agent/T-052-s3-requests-end f8c48e076e29b77b95af4f5c5c03cff5cc1b4a2f` (S2b, the profile step; contains S1 and S2a), then `git merge 09bc5e81b64b9492c1df252bdde52e85fc13d47e` (T1, which also changes `friends.ts`). I tried it: no conflict. If there is one, stop and tell me. The merge commit is the base of your diff. CRITICAL (`safety/**`; `auth/**` if you touch it). At most 320 added lines, tests included; tell me before you go over it.

S2b is still in review. If its review asks for a repair, I give you the new head to merge.

## Why
A friend request says who wanted to know whom. It is open for 14 days. Two days later nobody needs it any more, whatever became of it, and it goes, for everybody, not only for people who leave. One thing must survive: whether an account was ever *used*, because registration asks that (a used account is not replaced without a question, and a phone gets at most three used accounts in 30 days). S2b made the column for it.

## What
1. **Unknown by the line.** A request whose `expires_at` is before the stored line is unknown: no list shows it, and an action on it answers exactly as on an id that never existed (404, same body), in the plain look before the keys and again under them. The line is `eraseLineSql`; it is about 48 hours behind the clock, so this is 16 days after the request was made. One SQL condition, written once in `safety/erase/ended.ts` beside the others, used by every read.
2. **After a wait the row may be gone.** In `POST /v1/friend-requests/:id/actions` the read under the keys ends in `!`. A missing row is 404, never 500.
3. **No late word.** The sweep `expireRequests` tells both people of an expired request. After a long stop of the server it could tell of one that is already unknown: such a one is stored as expired, and nobody is told. Look at `cancelRequests`, `endRequestsOf` and `src/staff/tell.ts` for the same case, and say in the read-back what each of them does today.
4. **The step**, `safety/erase/request-step.ts`, like `consent-step.ts` (`git show fada9b4e725cb9d490c8f169477f31b415619ee1:projects/yaarian/services/backend/src/safety/erase/consent-step.ts`) and the chat step: bounded transactions, short limits, a result word, safe to run twice and to be killed at any point. **It has no caller in `src/`**: `ERASING=all` stays refused, S6 wires it in. One line at the top says so.
5. **Due for deletion** is stricter than unknown, as for the chats: before the line AND at least 48 hours before the database clock. Asked again in the statement that deletes. Status does not matter: one that still says `pending` goes too.
6. **`used` first, in the same transaction.** For both people of every request that goes, the mark is raised with `observedUseRankSql`, exactly as the profile step does it (only up, never down), before the rows are deleted. Write that raising once: if the profile step can share it without a change of behaviour, let it. Write the account row only when the mark really rises.
   What must hold: **`accountUsage` gives the same answer for every account immediately before and after the step**, for each status of a request, each direction, held or not, account active, suspended or closed, and also when the account is closed only afterwards.
7. **Locks.** A transaction that deletes many requests touches many accounts. Say in the read-back: how many requests per transaction and why; in which order the rows are locked so that two steps, the sweep, a block, a closing, an accepted request, a saved profile and a replacement at registration cannot deadlock with it; which account or pair keys it takes, if any, and what an unkeyed update of `accounts.used` can meet. `src/lock-sites*.test.ts` must know the new places. A refused lock (`55P03`, `40P01`, `57014`) is a "try again" word, not an error that stops the loop.
8. **How the loop finds work** (S6): one SQL expression or one function beside the step for "there are requests to erase", and one for "late" (still there 60 hours after `expires_at`). No id and no count in any log.
9. **Migration `046_request_expiry.sql`**, only for an index: `friend_requests_expiry` today covers pending rows only. Show the plan with 100,000 requests before and after. Numbers 043 to 045 are taken; a gap is allowed. The map (`map.ts`) and its tests must know the index. Nothing else goes into the migration.
10. **Words.** If the README of the backend says how long requests are kept, its sentence must be true at the end of this slice: the request is unknown after 16 days now, the row goes when S6 switches the step on.

## Not yours
No change in `packages/shared`, no package. `talk_requests` (practice calls, later). `loop.ts`, `check`, `dry-run`, `ERASING`. The app needs no change: a request that is no longer listed is simply gone. If you see that this is wrong, say so and do not repair it.

## Tests (red first)
- The list and each of the three actions at 15 days 23 hours and at 16 days 1 hour, for sender and recipient, each status, held or not; compared with an id that never existed, body and status.
- The action that waits for the pair key while the step deletes its row (real connections): 404.
- The table of point 6, every row of it, `accountUsage` before and after; and registration itself once: the question is still asked, and the third used account within 30 days still counts after its request is gone.
- 47 and 49 hours after `expires_at`; clock ahead, clock back, a line that stood still.
- Two steps at once; the step beside the sweep, a block, a closing, a profile save and a replacement (both orders); killed after each transaction and begun again.
- Somebody else's younger requests, friendships and chats keep everything, to the byte. A request that became a friendship goes, the friendship and its opening question stay.
- The two can ask each other again afterwards, as today.

## Faults to plant, at least
Line without clock; clock without line; due not asked again in the delete; mark after the delete; the mark lowered; a held request counted for its recipient; only the sender raised; the list without the condition; the action's second look without it; the missing row not caught; the late event sent.

**Checks:** `src/friends*`, `src/safety/**`, `src/auth/**`, `src/staff/**`, `src/discovery*`, `src/lock-sites*.test.ts`, `t1-*`, everything else that names `friend_requests`, typecheck, lint. I run the whole server suite.

**Trailer:** `Co-Authored-By: Codex <noreply@openai.com>`. Scratch `data/t052-s3/`; databases `yaarian_t052s3_test` and, made by the guard of S1, `yaarian_t052s3_guard_test`: drop both at the end, each with one plain command, program, script and name written out, no variables, no chain; it can take minutes, that is no hang.

First the read-back: five lines, then at most 20 lines of plan with your answers to points 3, 6 (who shares the raising), 7 and 9. Then stop and wait for my go.
