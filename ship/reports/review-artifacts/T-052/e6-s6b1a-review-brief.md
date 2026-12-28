# Review brief: T-052 E6 part 2, S6b1a (the loop that does every erasing step)

You are a fresh reviewer; you did not write this.
**Head:** `cf54e45bb19a4022c61f72b0b3c443285bf66cb0`. **Base:** `50191c9ba868ce98c78465406505e698d39c03e2` (a commit made only for measuring: the two lines below
it joined, S6a2 `769f9c26` and S3 `8c382763`, tree `4e8b82dd`). Look at `git diff 50191c9b cf54e45b`: 465 added lines, 13 files, about 210 of them product code.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D;
`e6-design.md` sections 4, 5, 6 and 8; `e6-s6b-brief.md` (what was asked; points 5, words, and the 60 hours go into the next slice S6b1b, so their absence is no
finding); the builder's PR text last.

**What it is.** The loop that erases chats once a minute learns the mode `all`: friend requests, consents and calls of ended pairs, profiles, bare
friendships, the last stamp. The steps themselves are reviewed and not to be reviewed again. The setting `ERASING=all` is still refused at the start, so no server
does this yet. The modes `off` and `chats` must do exactly what they did.

## Try to break these
1. **Modes `off` and `chats`: the same as before, statement for statement**, also with errors, a stop in the middle, a budget that ends inside a step, a list
   error, a pair that throws after the budget. The old loop body is gone and `queue.ts` does its work: compare the two against each other with the same script of
   answers, not only by the old tests.
2. **Nobody starves, nobody loops.** `queue.ts`: every way through the two loops; an item that always says "more"; one that always throws; one that never
   becomes due; 500 or more of those in front of one good one (the list has a limit of 500); a list error in one kind; marks at the end of a list; equal times.
   Can a kind be left out for ever? Can a minute never end? What if the clock given to it stands still or jumps?
3. **The narrowing** (`endableFriendshipSql`, `endableAccountSql`, `friendshipsOfSql` in `ended.ts`) in front of `endedForGoodAtSql` and `deletedAtSql`: is there
   any pair or account that is due and that the narrowing leaves out? Every way a pair can end for good. That would be data that is never erased, silently.
4. **The order of a minute and the needs of each step:** does a whole deletion end within the promise when several kinds have a lot of work? Each step's answers
   (`try_again`, `retry_later`, `waits_for_room`, `not_due`, `waits`, thrown) against what the loop does with them. An error whose COMMIT went through (F-T-052-1602).
5. **Two servers at once**, and a stop (`close()`) at any moment: it waits for the step under way; the longest time of that.
6. **`eraseRequestStep(pool, id)`:** with an id exactly that one or none; the older use without an id is unchanged.
7. **Cost** of an idle minute with 50,000 friendships, 20,000 accounts and 20,000 friend requests, nothing due, and with 5,000 due: each list alone, `EXPLAIN (ANALYZE,
   BUFFERS)`. The builder has not measured what the request list costs, whose order the new index of migration 046 cannot give.
8. **Six faults of your own**, in `queue.ts`, `all-queues.ts` and `ended.ts`; which test catches each.

**Run:** `src/safety/erase`, `src/friend*`, `src/lock-sites*.test.ts`, `src/app*.test.ts`, typecheck, lint. At most 2 workers. I run the whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on; answers to 1 to 8. Logs: a new file name written out each time, no
variable in a redirect, no loops with log names.

**New since the Opus review (10:49, Dec 28), for the Astra review.** The head is now `bf1585b36fc90ee98704530fa15bba0adf07da2e`, a join with S3's final head `dc635630e344bf96f3292a2808f04da156f97cbe`, which is also the base. Files: exactly those of `cf54e45b`
(tree `c7fd146f`); the diff is the same 465 lines. Do the full review at the new head. Beside it one short look with a verdict of its own at the join of S3: head `dc635630e344bf96f3292a2808f04da156f97cbe`, base `769f9c269472d1438670c522f579db0bd4b7b116`:
it joins `8c3827630bce837a49372b9af74244a0473169e6` (Astra PASS T-052.133) and `769f9c26` with nothing added. Make the join again yourself, compare the trees, look at what the two sides touch in common, run the scoped tests there once.
