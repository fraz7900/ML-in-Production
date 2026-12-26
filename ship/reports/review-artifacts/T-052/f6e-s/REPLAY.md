# T-052 F6e review S

Run from this worktree at `10feaa11241e65f13742db62d14a9427874803a7` with existing Node 24 packages, built shared package, PostgreSQL at 127.0.0.1 and the local commit `2250a4c2`. Use only when `yaarian_f6es_test` is absent. Each command creates it, runs one batch, then drops exactly that database without force. The maintenance connection is only for CREATE/DROP. Run sequentially. Each run replaces its own logs.

```sh
TMPDIR=$PWD/data/f6e-s TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/f6e-s/run.mts probe
TMPDIR=$PWD/data/f6e-s TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/f6e-s/run.mts tests
```

## Database and transaction probes

Read `probe.log`. The old `holds.mts` and `b.mts` use the new database name through base.mts. Both holds and traced now print a failed retry because the sleep trigger still exists and every retry should time out. The first attempt at replay stopped on traced's unhandled retry. Its database was dropped and the complete batch reran. b imports full and traced as before. In full, the healthy row leaves the queue, so the wrap position changes.

In `probe.mts`, v=1 waits for a deferred foreign key, v=2 for a second trigger queued by a deferred trigger, v=3 violates the foreign key. The observer checks both edges with the exact participating PIDs. The writer updates target while the waiter asks for it FOR UPDATE. The holder retains the parent lock until the writer has returned and its session has been reused. Check the original error identity, statement sequence, zero residual values and counts, one release, session PID and restored timeout. The 430 ms case delays delivery of a successful SET response before the next statement. The separate advanceLine call has no transaction timeout.

The mark probe keeps seven rows due by making their updates fail. It records actual step attempts at DELETE and checks two trips in database order, including a tied timestamp split across pages. It independently checks all six fractional digits. The earlier b probe verifies successful progress past failing rows.

`cases.mts` uses a scripted client and clock. The prior helper is read with git show and its http import redirected to the same unchanged HttpError class. Inspect the traces for errors, releases and afterCommit counts. Loss and read expiry are injected errors. No other session is terminated.

## Focused tests

`tests.mts` runs serial Vitest processes with one worker and fsModuleCache disabled. `vitest.config.mjs` changes source only in memory. Each module logs its load in `marks.log`. Check `tests.log` and each case's .log for the exact assertion. Nonzero Vitest exits for deliberately broken variants are expected. The runner records outcomes without treating every nonzero exit as proof of detection.

- clean runs all five F6e and both F6d 578 tests. replay uses the new first 578 test on the prior db.ts. old uses the old first test and prior db.ts.
- oldPlus and plus add 150 ms to the server cap before commit on each implementation, selecting only the first 578 test. The separate mocked SET test matches a literal 600 and can catch a changed cap on its own path.
- lateCaller delays propagation by 550 ms after rollback. wrongError substitutes a client timeout for PostgreSQL cancellation. Both select the two real wait tests.
- noLateRollback removes rollback after a late successful constraint check. lateSet removes it after a late SET LOCAL. These are different branches.
- wrongMonth swaps day and month. shortHour uses 12-hour time. firstAge omits just the age test on the first page. equal changes the final UPDATE alone to accept equality.
