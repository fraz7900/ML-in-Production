test(yaarian): join-check tests no longer depend on a fast machine (T-047 S2)

Test code only: `join-check.test.ts` and `join-removal.test.ts`. No product code changed.

## Cause
`postcommit cleanup cannot hold up a committed denial indefinitely` gave the decision 800 ms and put 350 ms and
200 ms of pauses inside it. On a busy machine the budget ran out, the decision rolled back, and the inbox row still read
`work: 'check'`. Reproduced on purpose by slowing the fake LiveKit (200 to 500 ms), and again by natural load with the
unchanged files: the same assertion both times. The server behaved correctly.

## Changes

| Test | Before | Now | What it proved before | What it proves now |
|---|---|---|---|---|
| `postcommit cleanup ...` (both files) | budget 800 ms | 5,000 ms (the server default) | Denial stored, cleanup does not hold up the reply, if the decision fits in 800 ms | The same, if it fits in 5 s |
| `AT-late-commit (a)`, `(b)` | fixed 300 ms wait | wait until the decision sleeps inside its held `COMMIT` | Late denial stands, fail-closed chain waits for its row, if the decision holds the call row within 300 ms | The same, without the 300 ms condition |
| `generation keeps changing` | budget 300 ms | 1,500 ms | Check error, nothing decided, more than one probe (needed within 300 ms) | The same within 1.5 s, plus one new assertion: at least 1.4 s passed, so the budget ended the retries |

One comment that named 800 ms was reworded. No existing assertion changed or went away.

## Faults still caught (old and new tests both run against each)

| Fault put into a scratch copy of `join-check.ts` | Test | Old | New |
|---|---|---|---|
| `detach:` removed (F-T-029-1121) | `postcommit cleanup`, both files | red | red, same assertions |
| Record steps capped at 100 ms, so the fail-closed chain cannot wait | `AT-late-commit (a)`, `(b)` | red | red |
| Late denial stored without its cleanup row | `AT-late-commit (a)`, `(b)` | red | red |
| Outdated-probe check removed | `generation keeps changing` | red | red |

- On correct code, a positive control (adapted from F-T-029-1161) sees the cleanup waiting on the call lock in
  `join-check.test.ts`, so its filter is not empty.
- With the decision slowed by 600 ms, the old `AT-late-commit (a)` and `(b)` go red and the new ones pass.
- One fault survived old and new alike: the decision's statement cap cut to 2 s. It does not stop the held `COMMIT`, so it
  is not a fault these tests can see.
- The F-T-029-1121 script was not run as written; its fault was applied by hand.

## Loaded runs
Both files with 2 workers, while `consent-receipts.test.ts` ran in a loop with 1 worker (48 runs, all passed).
Load average about 5 to 7.

| | Runs | Red | Time per run |
|---|---|---|---|
| Unchanged files | 5 | 1 (`join-check.test.ts`, `postcommit cleanup`) | 20.7 to 22.4 s for the green ones |
| This branch | 20 in a row | 0 | 20.3 to 24.9 s, median about 20.8 s |

`npm run typecheck`, `npm run lint` and `bash scripts/check.sh` pass.

## Tight spots left as they are
Spare time is estimated from the code, except where a number was measured.

| Test | Spare time | Note |
|---|---|---|
| `a slow fallback cannot permanently consume an alert without warning` | 550 ms | 1.45 s pause under a 2 s statement cap. The two pauses must add up to more than 2.5 s, so 750 ms is the most possible |
| 1,350 ms reply window, both `postcommit cleanup` tests | about 1.1 s or more | |
| `F-T-019-1221` | about 1.2 s | It took 4.3 s of its 5.5 s window in the failed full run |
| `treats an exhausted lock budget as a check error` | about 1 s | |
| `expect.poll` in `join-removal.test.ts:121` | up to 1 s (default limit of vitest) | Older line, never failed on correct code |

🤖 Generated with [Claude Code](https://claude.com/claude-code)
