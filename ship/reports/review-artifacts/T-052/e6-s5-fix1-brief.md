# T-052 E6 part 2, S5, fix pass 1: the lock scan must know the key of the call step

- Branch `agent/T-052-s5-call-step`, head now `938cfa68522051c42415e83771f3d740f80777a6`. Slice base
  `cf570e02fc68e355734e899a37ab659db66f7bc6`.
- Read: `e6-s5-r1-astra/result.json` and `route.test.ts`, `read.test.ts`, `scan.test.ts` beside it (the reproductions).

## What is wrong (F-T-052-1380, MAJOR; the same gap as F-T-052-1361 of the first review)
`lockErasePair` takes the pair's exclusive key, but the lock scan accepts it anywhere: in the report route, on a call read, in another job.

## What to do
The rule exists already, in the later slice S6c (`agent/T-052-s6c-guards`), and passed its first review there. It moves here, so that this slice
is right by itself. **Take it over word for word**, so that the two branches join without a conflict:

1. First commit, red: `src/lock-sites.erase-key.test.ts` exactly as it is at `a355809168a9d0f0adf8c6f4154e7d36acfcdecf` (63 lines). It must be red
   with an `AssertionError` before the rule is there; name which of its cases are red, and which are green already and why.
2. Second commit: the 17 lines of `src/lock-sites.ts` exactly as at the same commit. `git diff a355809168a9d0f0adf8c6f4154e7d36acfcdecf -- <the two
   files>` is then empty.
3. Nothing else. The other two findings are small and stay out: F-T-052-1381 has its test in S6c (F-T-052-1362), F-T-052-1382 goes with the next
   change of `call-step.test.ts`.

## Checks
- The reviewer's three probes (`route`, `read`, `scan`) are green now. Copy them into your scratch folder; they import by path, adapt only that.
- One fault: the new rule left out; the red cases again.
- `src/lock-sites*.test.ts`, `src/safety/erase/call-step.test.ts`, typecheck, lint. I run the whole suite myself.

## Finish
Commit, `git push origin agent/T-052-s5-call-step`, drop the test databases you made. Report: the full head, the empty diff of point 2, the red and
green counts, what was not run. Leave the scratch folder until I copied it.
