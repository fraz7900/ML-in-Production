# S4 round 2 · Astra · PASS

Reviewed fada9b4e725cb9d490c8f169477f31b415619ee1 to f0db268b9b9f06368e852e904524d5854a15fdbb. Slice base e154f96b9ea280a0b72c0dc56bebda8e5815f3e8. Both commits stay within the two permitted files. Reproductions landed first in 4fca3568. The repair changed the helper and left the assertions intact.

- F-T-052-1340 MAJOR fixed. No partial completion reproduced.
- F-T-052-1341 MINOR fixed for the unrelated schema. Both blocking edges are required.
- F-T-052-1342 MINOR fixed. Outer alias `t` works.
- F-T-052-1650 MINOR new, open. At consent-step.test.ts line 214 an unrelated checkout on the same pool can supply the second PID. See probes.inc lines 127–147 and control.log lines 73–105. Capture the PID from the intended transaction.

## Delta checks

1. The due test still requires a permanent end strictly before the line and at least 48 hours old at each destructive statement. The production line only advances. I varied the statement clock and, separately, forced even backward line changes over the two batch statements and four final writes. In 122 schedules, 120 incomplete groups returned `not_due` with rows and xmin unchanged and two complete groups returned `erased`. The final read ignores due and holds the same keys. A missing friendship still yields `nothing_left` and foreign keys prevent orphans. Skipping operations can delete only empty writers (two here). Resuming at owners with writers left raised 23503 and rolled back. A stable retry drained the pair.
2. Each counted table and column has a corresponding deletion or reset. Owners and notice are created on friendship insertion. The era reset skips generations without owners, the notice job updates existing rows, and warm-up and consent writes recheck eligibility under keys. The existing leftover and concurrency tests passed. No permanent retry cycle found. After a clock recovery, `not_due` can mean a write missed its window even if due again now. S4 has no production caller. A future loop should move on and reconsider remaining work on a later pass. The current chat loop advances its cursor.
3. Thirty empty calls gave median/max 0.78/2.72 ms for the final read and 32.83/76.20 ms for the step. The local plan used the friendship primary key and five indexed existence checks, 12 buffer hits. After a 520 ms delay the recheck had 379 ms left. A 650 ms sleep there raised 57014 and rolled back. The 1 s transaction budget starts after checkout.
4. All uses are in the two changed files, with `f` and `t`. Also tried `a`, `e`, `o`, `friendships` and `consent_erase_row2`. The exact inner name `consent_erase_row` still collides (42703). Reserve it.
5. Block, notice, v3 and era cases retain their ordering and assertions. The first wait has a retry limit, the second uses bounded polling, pool checkout is capped at 2.5 s and normal SQL at 12 s. No indefinite wait observed. The new spy can select a different promise. PID 1293569 never waited, yet PID 1293602 satisfied the barrier. This required extra same-pool work in the probe.
6. Three independent load-time faults printed LOADED and failed assertions. Checking only when nothing changed failed 3 of 6 clock tests (partial.log). Counting other pairs failed 1 of 1 (pair.log). Dropping the second blocking edge failed 1 of 1 (edge.log).

## Runs and limits

- `bash data/t052-s4-a2/checks.sh` passed 667/667 in 37 files, including consent-step, erase and lock-sites. No scan violations.
- From the backend, `npm run typecheck` and `../../node_modules/.bin/eslint .` both exited 0.
- `bash data/t052-s4-a2/probes.sh` ran the control (15 passed, 1 failed for 1650) and three expected red runs. Each Vitest invocation used the required flags. For replay use fresh literal log names because the scripts prevent overwriting. Both databases and scratch remain.
- Source review used the assigned round-1 Astra result. The unrelated T-048 example supplied only the JSON format. No other review evidence used. No full backend suite, workspace-wide checks, production-scale timing or S6 integration. Project sources and the pre-existing untracked debug file were untouched.
