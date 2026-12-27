# Replay of the J5 review, O (b7ad045f)

From the worktree root, with Postgres and Redis on 127.0.0.1, an empty database `yaarian_j5o_test`, and
`npm run build:shared` done in `projects/yaarian`. One run at a time. No tracked file is changed: the faults are put in
while the file is loaded (`faults.mjs`), and each load leaves a line in `marks.txt`.

```
bash data/j5-o/merges.sh
node data/j5-o/surface.mjs
YAARIAN_TEST_DATABASE=yaarian_j5o_test node projects/yaarian/node_modules/vitest/vitest.mjs run --config data/j5-o/vitest.config.mjs data/j5-o/<probe>
bash data/j5-o/faults.sh <test file> <fault>...      # "none" = without a fault
```

| Probe | Shows | Findings |
|---|---|---|
| `together.probe.test.ts` | staff, erasing, cleaning, replaced accounts, the pool, log lines | 603 |
| `migrate.probe.test.ts` | empty database and main's last (028) end the same | none |
| `stop.probe.test.ts` | closing the two jobs, a late start, a turn after the stop | 600, 601, 602 |
| `scan.probe.test.ts` | what gets past the lock scan (about 50 s) | 604 |

`scan.probe.test.ts` needs `lock-sites-server.ts`, the checker of e13b55f1, which lies beside it. Its lines `insert:` in
`measured.log` are a first try without a baseline: use the lines `insert2:`. The server's own checker already objects to
the joined `decide.ts` and to the two erase files, so only `staff/read.ts` compares fairly.

| Fault | j5a-together | older tests | my probe |
|---|---|---|---|
| small-not-started, erase-not-started, small-not-closed, erase-not-closed, small-word-missing, erase-word-missing | red | not run | not run |
| one-after-the-other | green | green | red |
| close-error-swallowed | green | green | red |
| late-start | green | green | red |
| wall-clock | green | red (`f6b.test.ts`, 594) | not run |
| wide-exists (lock-sites.ts) | not run | red (`lock-sites.test.ts`, 522) | not run |

Logs: `faults-together.log`, `faults-older.log`, `faults-mine.log`, `faults-clock.log`, `faults-scan.log`.
In `faults-clock.log` one case of `f6b.test.ts` (603) is red without a fault as well: it starts `tsx` from the current
folder and I ran it from the root. Run from `services/backend` with its own config it passes.
