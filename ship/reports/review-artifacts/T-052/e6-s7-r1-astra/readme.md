# T-052 S7 round 1, Astra

All paths below are relative to worktree root. HEAD is d61365fb717f7b038d357f8622817972185dd462.
Run only on the designated local test server, port 5433. Reserve both databases named in cleanup.sh.
Each command takes slot a and runs at most two Vitest workers. The scripts assume installed workspaces and Node 24.

```
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/baseline.sh
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/checks.sh
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/faults.sh
flock -w 7000 /tmp/yaarian-tests-a.lock bash data/t052-s7-a/cleanup.sh
```

In this worktree the first script stopped at workspace lint due to unrelated ignored mobile files. The second script lints tracked files and runs the clean tests and seeds. The worlds file has a constant world(1), so alternate seeds vary only the model. The third script loads exactly one transformation at a time via fault.config.mjs. For a single reproduction keep the corresponding run_review_fault invocation with its definitions. Marks record module evaluation and, for faults with conditional writes, rows or effects. No marks contain credentials. Check individual test results inside each FAULT section because some include an older test as an independent control. An older test can fail in the same invocation as a passing S7 test.

The profileOnly case adds a legitimate setup action in the test. It leaves production alone. Every other case mutates product behavior. These are tests of test sensitivity. A planted failure does not imply the deployed job has the planted defect.

