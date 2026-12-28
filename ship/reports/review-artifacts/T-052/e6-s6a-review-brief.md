# Review brief: T-052 E6 part 2, S6a1 and S6a2 (the last erasing step)

You are a fresh reviewer; you did not write this. **Two pull requests, stacked, one review of each**; my message names the exact full heads, the
bases, your finding ids, databases and scratch folder. Give **two verdicts**, one per head. Nothing here has a caller yet.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D;
`e6-design.md` sections 3, 5, 6 and 8; the six conditions for S6, the changed rule for invitation codes, and the notes on S6a in
`ship/decisions.md`; `e6-s6a-brief.md` (what was asked). The parts below (S2b, T4, S4, S5) are reviewed on their own: look at them only where
the last step leans on them.

**Why it matters.** Nothing can be undone after these two acts. A friendship row that goes too early takes away what a living person still has.
An `erased_at` that comes too early is a false statement to somebody who asked to be forgotten. One that never comes breaks the promise of 30 days.

## S6a1, `eraseBarePairStep`: try to break these
1. The row goes only if the profile of one of ITS OWN two accounts is erased, and this stands in the `DELETE`. Every other state of the two
   accounts: closed, asked, barred, suspended, both, neither; a block or an unfriending in either direction.
2. Nothing of the pair is left: messages, consents, owners, operations, writers, notices, calls, participants, attendance, room work, inbox.
   Is a kind of row missed that no foreign key would refuse? Look at columns ON the row too: what information goes with it that some reader
   (staff report, call facts, block list, client sync) still needs?
3. The pair keys: every writer that could make or change a row of this pair takes them. The step takes no consent era lock: is the reason given
   true for every writer?
4. Other readers when the row vanishes under them: requests with this friendship id that are under way, web socket events, pushes, mint checks.

## S6a2, `finishAccountStep`: try to break these
1. The count is made from the erase map. Is there a table or column with the id of the account that the map calls "goes" and the count does not
   reach; or that the map does not know? Make a real history over the real routes, all kinds of rows, and look for the id in every table.
2. The table in `pr-2.md`, "Can the count be true while a row is being written by a connection that began earlier?": check each line against
   the code. This is where a false `erased_at` would come from. Use two connections, not only reading.
3. The two exceptions: a code still in its time does not count; room work and inbox are not asked. Is the reasoning complete?
4. `accountEraseWorkSql` and `bareEraseWorkSql`: does work ever stay invisible (never done, never late), or visible for ever?
5. Migration 047: six indexes, no others; the test that asks an index for every counted key; the measurement (repeat it at one size of your
   own). Does the planner use them with small tables, stale statistics, prepared statements?
6. Two people who delete at the same time, in every order; the same step twice; a stop behind every statement, also between COMMIT and answer.

**Tests:** plant at least six faults of your own, different from the tables in `pr-1.md` and `pr-2.md`. Run the new tests, `src/safety`,
`src/staff`, `src/lock-sites*.test.ts`, typecheck and lint. I run the whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on.
