# PR 130 round 1 reproduction

Compared git archives of origin/main cc59d27d9914b0a9d4086828e56413a8f2282368 and head aefc2c4d2bf9f22040844e8eeaaf04c5fa3a281e on Node 24.21.0 and Vitest 5.1.2 with local Postgres. The three-dot diff starts at 88df087. Main has advanced since that merge base. The archives shared the same locked dependencies and identical shared package built at head.

Run in each archive's `projects/yaarian/services/backend` with DB tests enabled. Use separate shells for the two blocks so the join trials overlap part of the stale-room loop. Each Vitest process takes one file. Keep all trial outcomes, including failures.

```bash
for trial in {1..10}; do echo "trial $trial"; ../../node_modules/.bin/vitest run src/stale-room.test.ts; done
```

```bash
for trial in {1..5}; do echo "trial $trial"; ../../node_modules/.bin/vitest run src/join-removal.test.ts -t 'postcommit cleanup' & removal=$!; ../../node_modules/.bin/vitest run src/join-check.test.ts -t 'postcommit cleanup'; echo "check=$?"; wait "$removal"; echo "removal=$?"; done
```

| Check | Main | Head |
| --- | --- | --- |
| stale-room, all 22 tests | Trial 6 failed at line 275 with two distinct call IDs in closed, expected only the current call. Nine passed. | All ten passed. |
| join-check, line 77 | Trials 1–3 saw pending/check instead of pending/remove. | Five passed. |
| join-removal, line 108 | Trials 4–5 saw an undefined row instead of pending/remove. | Five passed. |

The extra call reproduces cross-case interference in F-T-019-2111 at a different assertion from line 231. The join failures reproduce F-T-019-2112 and the early release in F-T-019-1927. F-T-019-1924 did not recur in these trials and remains open.

At head, `../../node_modules/.bin/vitest run src/pair-lock.test.ts` passed all eight enabled tests, including positive and negative controls. The S0-4 fence case was skipped by its existing flag.
