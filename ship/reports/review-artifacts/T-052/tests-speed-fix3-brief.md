# T-052 slow tests: last narrow pass (D-601), two findings only

Branch `agent/T-052-tests-speed`, start at `88f53c446efbec83abc02a35daa4e1631e38379e`. Two files may change:
`projects/yaarian/services/backend/src/staff/rest.test.ts` and `.../src/staff/codes.test.ts`. No product code, no other
test, no helper. If you need a third file, stop and tell me.

Evidence, readable in the main checkout: `ship/reports/review-artifacts/T-052/tests-speed-r3-astra/` (`report.md`,
`result.json`, `count.mjs`, `cleanup-probe.mjs`, `verify.sh`, logs `base3`, `head3`, `clean`, `fixed`, `base4`, `head4`,
`repaired4`). Copy what you use into your own scratch; do not write there.

## 1. F-T-052-1780 (MAJOR), `rest.test.ts`

`readByPlan` counts only plan nodes with a `Relation Name`. A query that gathers all reports once (`WITH targets AS
MATERIALIZED …`) and then goes through them for each of the 800 people passes with 54,120 rows, although 3.2 million
gathered rows are gone through.

- Do not add one more node type to a list: that leaves the next one out. Suggested: count EVERY node of the plan, its
  `Actual Rows` plus everything whose key begins with `Rows Removed by` (filter, join filter, index recheck), times
  `Actual Loops`. If you see a better way, say so in the report.
- Measure the unchanged query and each fault again, and set the limit from the numbers: at least twice the unchanged
  number, at most a third of the smallest fault. If no number fits between, stop and tell me. Correct the comment above
  the test to the new numbers.
- The filter for the three table names gets the `i` flag.
- Red first: one small case that holds the counter itself. It sends a query of the test's own that gathers the reports
  once and goes through them for each of the 800, and expects the counter to see more than the limit. Commit it red at
  the old counter, then the repair. At most about 15 lines.
- Faults, each in memory while loading, each red with an AssertionError: the reviewer's CTE fault (`count.mjs`); the
  fault this test was made for (counting before paging, without CTE); the same work as a join without an index, so that
  the rows fall out in a join filter.

## 2. F-T-052-1781 (MINOR), `codes.test.ts`

The mock of "returns unsure with no code when COMMIT fails after writing" (about line 139) takes no argument in
`release` and gives a connection back that is still inside its transaction. Pass the argument on to `client.release`.
I approve this change of an older test. Show the time of the clean-up before and after (10 s, then about 0.1 s). No new
time limit in the test.

## Checks and end

The rules of your earlier briefs stand: flock slot a in front of EVERY vitest run, database on 127.0.0.1:5433 with your
own name, `--no-fsModuleCache --maxWorkers 2`, new log names in a folder that exists, no `rm`, no `git checkout` of files,
a dcg block means stop and tell me.

Run: both files three times each, `src/staff` once, typecheck, lint. I do the full run. Push the branch with a plain
`git push origin agent/T-052-tests-speed`. Report: full head, added and removed lines, the numbers (unchanged query, each
fault, limit), the fault table with the assertion messages, what was not run. About 30 lines in all; past 45 stop and
tell me.
