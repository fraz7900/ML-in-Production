# T-016 round-2 Opus second review: artifacts (head 0be9a1b, baseline 7df1c84)

Trees were extracted with `git archive <commit> projects/yaarian | tar -x -C /tmp/t016r2opus-base.pTDP/<commit>`, with
`projects/yaarian/node_modules` symlinked to the reviewer worktree's lockfile-only install (no dependency changes in the delta).
Run everything from `projects/yaarian/services/backend` of the extracted tree with `node ../../node_modules/vitest/vitest.mjs run ...`.

## Logs (`logs/`)
- `typecheck.log`, `lint.log`, `test-m1-run1.log`, `test-m1-run2.log`: worktree at 0be9a1b (213 shared + 103 backend, DB and LiveKit running).
- `backend-run3a/4a/4b-concurrent.log`, `backend-run5a/b/c-load.log`: backend suite under concurrent load (two and three parallel suites, plus mutation runs). `backend-run3b` is a harness error (wrong cwd), not a test result.
- `failfirst-4435a1d-on-7df1c84.log`: the delivery failing-first tests (commit 4435a1d = 7df1c84 source).
- `failfirst-2a55961tests-on-7df1c84*.log`: the provisioning failing-first tests on 7df1c84 source; `-stateagnostic` maps any row to `ambiguous` so failures are behavioural, not the missing `state` column.
- `mutations.log` / `mutations.json`: `probes/mutate.py` against a /tmp copy of 0be9a1b (each file restored from git afterwards).
- `probes-head-0be9a1b.log`: probes A, B, C, E. `probe-e2-head.log`, `probe-h-head.log`, `probe-h-under-M5.log`.
- `probe-c-baseline-7df1c84.log`: probe C at the baseline.
- `probe-delivery-head.log`, `probe-delivery-baseline-7df1c84.log`: probes D and D2.
- `probe-migration-head.log`: probe F (migration 008 upgrade). `probe-transport-head.log`, `probe-transport-under-M3.log`: probe G.

## Probes (`probes/`)
- `integration-probes.part.ts` (A, B, C, E), `integration-probes-e2.part.ts` (E2), `integration-probe-h.part.ts` (H): append inside the
  integration describe of `src/backend.test.ts`:
  `head -n 1742 src/backend.test.ts > src/probe-r2.test.ts && cat <part> >> src/probe-r2.test.ts && echo "});" >> src/probe-r2.test.ts`
  then `vitest run src/probe-r2.test.ts -t PROBE`. (On the 7df1c84 tree use `head -n -1`.)
- `probe-delivery.test.ts` (D, D2), `probe-migration.test.ts` (F), `probe-transport.test.ts` (G): copy into `src/` and run.
- `probe-transport.test.ts` and PROBE-H are the proposed tests for F-T-016-101 and F-T-016-102 (they kill mutations M3 and M5).
