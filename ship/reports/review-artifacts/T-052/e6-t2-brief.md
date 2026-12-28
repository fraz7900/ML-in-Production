# T-052 E6 part 2, slice T2: an old friend call is no longer known (404) once its pair ended before the line

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, then `e6-design.md` (revision 3a) section 5 (step 3, "No waiting, no crash") in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/` (it is not in your worktree). Work rules: section "Both" of `e6-s1-t1-brief.md` there, unchanged, except the base and the trailer named below.

**Base:** `09bc5e81b64b9492c1df252bdde52e85fc13d47e` (slice T1, reviewed by Opus). Branch: `git switch -c agent/T-052-t2-old-calls-404 09bc5e81b64b9492c1df252bdde52e85fc13d47e`. CRITICAL (`calls/**`, `rooms/**`, `safety/**`). At most 250 added lines, tests included; tell me before you go over it.

## Why
Slice S5 will erase friend calls of pairs that ended more than 48 hours ago, in steps. Nobody may be able to tell from an answer whether the job has already come by. So the server stops knowing such a call before anything is erased: first by the line, later because the row is gone. Both give the same 404.

## What
1. **One rule, one place.** In `safety/erase/ended.ts`, beside the others, one SQL expression for "this call is still known to this viewer": not a friend call, or its pair is open for the viewer, or it ended at or after the line. Built from `endedAtSql` and `eraseLineSql`; nobody writes the condition twice. The other person is the party of the call who is not the viewer. A missing row in `erase_line` means: not known, as for reports.
2. **Three doors, all by a plain read before any key, row lock, LiveKit request or write:**
   - `GET /v1/calls/:callId` (`readCall`),
   - `POST /v1/calls/:callId/actions` (`isTerminalCall`, or where it is asked),
   - `POST /v1/calls/:callId/token` (`mintPrecheck`, in its snapshot).

   Answer: 404 `not_found`, exactly the answer for an id that never existed: same body, same headers. The order of the answers before it stays (401, 400, 429 first).
3. **No second check under the lock.** The line only moves forward, and a row is erased only after the line has passed its end. What happens between the look and the lock is a row that is gone, and that is 404 already (F-T-052-1001). Show it with a test: the row is deleted by SQL between the plain read and the lock, for the actions and for the token.
4. **What does not change:** practice and open calls (no friendship; P1 is their slice), calls of a pair that ended less than 48 hours ago, calls of an open pair of any age, reports (they have the same rule since F2), the staff screen, the sweep, the webhook and every clean-up of rooms. A clean-up that is still pending goes on as before: only the person's own answer changes from 503 to 404 after the 48 hours.
5. A suspension of the other person counts as an end while it lasts (as for reports and chats); after a lift the call is known again. The viewer's own suspension does not count here.

## Tests (red first, each for the right reason)
- Pair ended by a block (from either side), by removing the friendship in SQL, by a deletion, by a suspension, and lifted again: at 47 and at 49 hours by the line, all three doors, for caller and callee.
- The 404 of an old call and of an id that never was: equal status, body and headers.
- After a new friendship of the same two people: calls of the old one stay unknown, a call of the new one is known.
- A practice call of the same two people 49 hours after a block: answered as today.
- No waiting: with the exclusive pair key and the call row held by another connection, each door answers 404 at once for an old call.
- No request to LiveKit and no new row in `call_participants` by the token door.
- The doors against a row deleted in between (point 3).

## Faults to plant, at least
Clock instead of line; `>` instead of `>=`; the rule left out at each door in turn; the viewer's own suspension counted; the two parties swapped; practice calls included; the check after the pair key.

## Look for
- Other routes or events that answer with a friend call of an ended pair (lists, resync, `talk/reads.ts`, `delivery.ts`): name them in the read-back, with what they do today.
- What the app does with a 404 for a call it still shows (read `apps/mobile/src/calls` only; no change there): say in one line whether somebody could be stuck.

**Checks:** `src/calls/**`, `src/rooms/**`, `src/safety/**`, `src/lock-sites*.test.ts`, every test whose name begins with `t1-`, typecheck, lint. I run the whole server suite.

**Trailer:** `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`. Scratch `data/t052-t2/`, database `yaarian_t052t2_test`. Drop it at the end with one plain command, program, script and name written out, no variables, no chain; it can take minutes, that is no hang.

First the read-back in five lines and at most 12 lines of plan. Then stop and wait for my go.
