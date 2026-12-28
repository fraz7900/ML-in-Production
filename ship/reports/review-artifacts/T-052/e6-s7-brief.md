# S7: the independent model test of the erasing job, tests only, third author (T-052 E6)

You wrote none of the S and F slices and did not review them. That is the point: the promise told again by somebody who has not read the authors' tests. The switch `ERASING=all` may be set on a server only when S6b2b and S7 are green. **No product code.** If a test shows that the product is wrong, that is your best result: leave the test red, save it, stop with it and tell me. Never bend a test to what the code does.

**The goal:** after a deletion, everything the design promises to erase is gone by day 30, never too early; nothing that must stay is touched; and nothing the living see tells a block from a deletion.
**The larger feature:** deleting an account keeps its promise.
**What depends on it:** no profile, request or call of a real person is erased before this is green.

**Read, in this order:** `PROJECT.md`; `docs/project-map.md`; `docs/lessons.md` Part C and D; `e6-design.md` beside this file, sections 1 to 6 and the S7 lines of section 8; the backend README, the part about erasing; then the routes you call. **Do not read `src/safety/erase/map.ts`** and take no expectation from it: your table of what goes and what stays is written by you from design section 6. Read the authors' tests in `src/safety/erase/*.test.ts` only for helpers, and only after your model is written. `test-last-step.ts`, `test-call-ends.ts` and `test-db.ts` are helpers you may use.

**Base:** `fffd8936ccfd2e6a25210a22e40f954fec0e00cf` (the whole job with its switch). `git switch -c agent/T-052-s7-model fffd8936ccfd2e6a25210a22e40f954fec0e00cf`. Two slices of at most 350 lines each, the second branch on top of the first: `agent/T-052-s7-model`, then `agent/T-052-s7-worlds`.

## Slice 1: the model (`src/safety/erase/s7-model.test.ts`, if needed one helper file `test-s7-model.ts`)
- Twelve people. A seeded random run (the seed is printed in every failure and can be set by hand) of acts over the real HTTP routes: request, accept, decline, message, consent on and off, a friend call that ends in each possible way, block, report, delete, a suspension and its lift; and steps of time; and rounds of the real job with `ERASING=all`, as the server's loop runs it. Your model keeps in plain test code what must be there, what must be gone and what may be either.
- **After every COMMIT of the job** (not only after every round): (a) what must stay is unchanged, compared as whole rows; (b) nothing forbidden was written; (c) nothing is gone before its time. Watch the commits from the test's side of the pool, not by changing the product.
- At the end of the time: everything due is gone, for both sides, and each finished account holds only the shell of section 6.
- **Nothing new between two people after their end:** every route that can write between a pair is tried in the run, before and after the erasing, and is refused or writes nothing.
- These must appear in the run by force and not by luck: both people of a pair delete; one deletes after a block; a room that never settles holds its call, the bare friendship and `erased_at`; a reported call keeps its four facts; an invitation code still in its time; a report that is kept as evidence; the clock back 25 hours and ahead by 23 and by 25.
- A few fixed seeds, together under about a minute. Give me separately, in your scratch, a longer run over many seeds, once.

## Slice 2: two worlds (`src/safety/erase/s7-worlds.test.ts`)
L is the living one. World A: the other person blocks L. World B: the other person deletes the account. Everything else alike. On days 1, 3, 15, 17, 27, 28 and 30, L's answers (status and body) on EVERY route L can call about the other person or that lists people, chats, requests, calls, reports are the same in both worlds, apart from random ids and times, which you replace by names in one small function of your own and say which. Where the design itself allows a difference, quote the sentence in the test. Find the list of routes from the running app and not from memory, so that a new route is not forgotten.

## Time
No waiting. Move the stored times back in your own test database or use the clock the job's interface offers; say in one line at the top which, and why that is honest. Never change the clock of the computer or of a container.

## Proof
Planted faults in the product, one by one, `--no-fsModuleCache`, each proven loaded by a mark in a file and taken back after; a table with the red test and its message (an AssertionError, not a crash). At least: a row deleted one hour early; a friendship deleted while neither profile is erased; `erased_at` set while a room is open; the handle emptied; a block row deleted; consent rows of a living pair deleted; the requests step skipped; a message route that does not look for the end; `used` lowered; the four facts of a reported call lost; one route that answers differently in the two worlds. A fault that stays green means the test is not finished.
Then: both files three times in a row green; `src/safety/**` and `src/lock-sites*.test.ts` once; typecheck; lint. NOT the full run: I do that.

## Rules
- **First answer, then stop (read-back, five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know. Below it at most 15 lines: how your model looks, how you see every COMMIT, how you move time. Then wait for my go.
- The section "Both" of `e6-s1-t1-brief.md` beside this file holds, except its commit id and its trailer. Yours: `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`. Older tests stay as they are.
- **Test runs are scarce: at most two run at once on this computer, for everybody.** Write first, run little, and group what you want to know into one run. EVERY vitest run has this form, from `projects/yaarian/services/backend`, and waits by itself:
  `flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s7_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`
  Never delete the lock files. Make `yaarian_t052s7_test` yourself on port 5433 (the throwaway server), and at the end drop it and `yaarian_t052s7_guard_test` by full name. Nothing on port 5432.
- Scratch and logs only in `data/t052-s7/` at the TOP of the worktree, made in a command of its own; every log a new file name written out.
- Push only your own branch by name (`git push origin <branch>`, never `-u`), at least every 30 minutes. No pull request, no container, no install, no fetch, no subagents, no `paseo` commands.
- A dcg block or a refused permission: stop that step, report code and command, find no other way (exceptions only D-162 and D-583).
- No personal, cost, tester or legal details in commits or texts. No `shipctl report`.
- **At the end, in few lines:** both heads, the line counts, the fault table, everything red with its reason, what was not run, and a PR text for each slice in your scratch, which you leave until I have copied it.
