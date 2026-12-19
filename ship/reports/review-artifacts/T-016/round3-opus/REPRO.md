# T-016 round 3 (D-025 fix pass 2): Opus delta review of e607d31..1e514a6

Node 24 and the shared local stack (Postgres 16, Redis, LiveKit with `room.auto_create=false`). Each tree was a
`git archive` copy with its own test database (`yaarian_r3opus_<tree>`; isolatedDatabase adds a unique schema).
Only `npm ci --ignore-scripts` from the committed lockfile was run.

```bash
set -eu
export YAARIAN_DB_TESTS=1 NPM_CONFIG_IGNORE_SCRIPTS=true
A=/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-016/round3-opus
S=<scratch dir>
for c in 1e514a6 e762fa6; do mkdir -p $S/$c; git archive $c | tar -x -C $S/$c; \
  sed -i "s/yaarian_t009_test/yaarian_r3opus_$c/" $S/$c/projects/yaarian/services/backend/src/test-db.ts; done
cd $S/1e514a6/projects/yaarian && npm ci --ignore-scripts && npm run typecheck && npm run lint && npm run test:m1
ln -s $S/1e514a6/projects/yaarian/node_modules $S/e762fa6/projects/yaarian/node_modules   # lockfile and packages/ identical
# reproductions: fail at e762fa6 (tests on e607d31 code), pass at 1e514a6
(cd $S/e762fa6/projects/yaarian/services/backend && ../../node_modules/.bin/vitest run src/backend.test.ts -t "F-T-016-1[23]")
(cd $S/1e514a6/projects/yaarian/services/backend && ../../node_modules/.bin/vitest run src/backend.test.ts -t "F-T-016-1[23]")
# probes and mutations on a second 1e514a6 copy (B = its services/backend)
python3 -I $A/insert.py $B/src/backend.test.ts $A/probes.inc
(cd $B && ../../node_modules/.bin/vitest run src/backend.test.ts -t "R3-P|F-T-016-1[23]" --reporter=verbose)
python3 -I $A/mutations.py $B logs/                                   # with the probes
python3 -I $A/mutations.py $S/1e514a6/projects/yaarian/services/backend logs/ "." \
  M2-reread-ignores-state,M3-no-reread-guard,M8-no-attempts-threshold,M9-no-age-threshold   # committed suite only
```

Results (logs in `logs/`):
- typecheck exit 0, lint exit 0; `test:m1`: shared 213/213 passed, backend 106/106 passed with DB and LiveKit tests (`test-m1-head.log`).
- At e762fa6 (pre-fix code): F-T-016-12 fails (`expected [] to have a length of 1`), F-T-016-13 sender test fails
  (`expected [ +0, [] ] to deeply equal [ 1, [ { state: 'sending' } ] ]`), and the retired-record test passes (regression guard).
  All three pass at 1e514a6 (`focused-repro-e762fa6.log`, `focused-head.log`).
- R3-P1 (sender delayed before the fence; the release goes first): passes at head, `{"opened":0,"cleanup":0,"states":[],"rooms":0}`.
  It is the only test that fails under M2 or M3 (re-read guard removed). The committed suite passes all 65 with M2 or M3
  applied (`mutations-committed-summary.log`). This is F-T-016-201.
- R3-P2 (a statement error in the fence, simulated by `pg_cancel_backend` on the waiting sender): `{"first":500,
  "later":[503,503,503],"opened":0,"states":[{"state":"sending"}],"rooms":0}`. Nothing was sent, but the record stays
  `sending` until an operator releases it. This is F-T-016-202.
- R3-P3 (thresholds: attempts 3, age 3600 s): exactly one line `{"error":"room_cleanup_stuck"}`, row
  `{"attempts":5,"alerted":true}` (`probes-p3.log`). In `probes-head.log` R3-P3 failed only because my first poll timeout
  (12 s) was too short for 5 passes ~3 s apart. That failure left a spy in place, so the next F-T-016-12 run failed with it.
  With the timeout raised to 25 s (now in `probes.inc`) both pass, and F-T-016-12 passes alone twice.
- Mutations with the probes (`mutations-summary.log`) were each caught: M1, M4, M5, M6, M7, M8 and M10 by the committed
  tests or the probes, and M2/M3 only by R3-P1. M9 (age threshold removed) survives everywhere. M8 (attempts threshold
  removed) survives the committed suite: F-T-016-12 passed in that run, and its 6 failures were unrelated 5 s timeouts on
  the shared stack. This is F-T-016-204.
- Migration 009 on an existing row (`migration009.log`, rolled back): attempts 0, alerted false, and an aged record warns on its first pass.
- README release SQL is byte-identical to the test `OPERATOR_RELEASE` constant. Postgres: `tcp_keepalives_idle=0`
  (OS default), `idle_session_timeout=0`, `statement_timeout=0`.
