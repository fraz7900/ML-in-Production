# Runs and limitations

All work used the requested detached head and scratch directory. See result.json for findings and review.md for questions 1–9. No ledger writes. Both test databases were left in place. Standard isolated test fixtures remove their own schemas. No sessions were terminated.

## Commands and evidence

Scripts below run from the worktree root with bash in data/t052-s5-a. Each contains the exact Vitest command. Use fresh log names for any repeat. Do not repeat the scale load.

- Shared sources were newer. Ran npm run build in projects/yaarian/packages/shared (shared.log).
- race.sh passed 16/16. scale.sh passed 1/1. waits.sh passed 7/8, including 42 base/head comparisons in one test. Its erroneous purge count was rechecked alone by checks.sh, passing 1/1 selected (cycle.log). overlap.test.ts passed 7/7 in extra.sh. observed.sh passed 2/2 clean controls. Thus 34 distinct runtime tests passed including the isolated rerun.
- checks.sh ran the named groups with --maxWorkers=2. All 1,637 tests in 110 files passed (checks.log). Node emitted MaxListenersExceededWarning on pool/client objects. No timeout failures. Backend typecheck and lint exited 0 from projects/yaarian with node_modules/.bin/tsc --noEmit -p ../../data/t052-s5-a/tsconfig.json and node_modules/.bin/eslint services/backend/src --ignore-pattern '**/zz-s4b-head-privacy.test.ts'. Both logs are empty on success. The scratch tsconfig extends the backend config and excludes the unrelated untracked file. Git diff --check was clean.
- From projects/yaarian/services/backend, ran ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --config ../../../../data/t052-s5-a/probe.config.mts with scan.test.ts, route.test.ts and read.test.ts separately. See same-stem logs. The scanner checks intentionally failed with assertions and counts. Only route and read violations of existing rules determine the severity of 1380.
- finish.sh runs extra.sh then faults.sh. marked.sh runs observed.sh then repeats the two green mutations with explicit runtime markers. The Vite transforms in faults.mts exist for one invocation only. They never write backend source. Each credited failure has LOADED, AssertionError and a Tests count in one log.

## Faults

The checked-in tests caught 12 of 16 with assertions. See m-<name>.log for lineOnly, clockOnly, barred, kind, cleanup, provision, inbox, callDue, retry, pair, ringing and size. Each has one failing assertion. order and participantDue raised database errors only, excluded from that count. The separate m-order-own.log and m-participantDue-own.log each show one assertion failure against a clean two-test control. The latter observes actual visits through a sequence that survives rollback. staleInbox and fake23503 survived the entire 15-test file with explicit markers (m-stale-verbose.log and m-fk-verbose.log). Independent tests caught both (m-stale-own.log and m-fk-own.log). The first silent green runs were excluded from the proof. The scanner mutations are separate from these 16.

## Not run

1. No host clock manipulation. Used timestamps and line changes in isolated schemas. No exhaustive clock jumps between every pair of statements. No separate security assessment of selection.
2. Stub media only. No external LiveKit or real occupied audio. Ran both inbox snapshot orders, normal signed local webhook intake and redelivery, cleanup and occupancy overlaps. Did not force each writer and every provisioning RPC at every possible boundary or a real process crash.
3. No connection termination, process kill, indefinite backlog soak or operator command against a live room. Used interrupted transactions, committed boundaries, seeded provisioning states and retries. No proof of eventual progress under permanent failure.
4. No privacy inference, attribution or other security probing. Late delivery callbacks used a stub, no real device, push provider or socket reconnection. No replay of a full server outage.
5. No forced server deadlock detector setting, network loss at COMMIT, checkout starvation or indefinite contention. Observed the real report cycle and 57014. The 40P01 branch used a synthetic error in the checked-in tests. No S6 integration.
6. Ran the specified load once. Lock times are client bounds. No server-side per-row timestamps, other cardinalities, heavily populated room tables, or multiple reports per call at scale.
7. No timing comparison, old-versus-unknown timing script, side-channel or security assessment. Compared functional status, code, commit flag, log reason or success/due in 42 cases. No exhaustive cross product of every refusal, correct accepting session and relationship state. Compared projections in snapshots and read the locked path. No independent lock-time instrumentation of every field.
8. Tested direct and aliased use, call read, report request, another job and row-first order with the production scanner in memory. No exhaustive syntax variants or builds of hypothetical callers.
9. Compared post-red assertions by diff. Did not run the broken b58aaf5e fixture, replay every prior assertion on every fault, or repeat the author's separate report-callee fault. No security mutations. No whole backend suite, CI or mobile runs.
