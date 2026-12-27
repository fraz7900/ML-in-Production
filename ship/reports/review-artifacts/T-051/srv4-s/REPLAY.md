# T-051 srv4 S | PASS at 118a42a4 vs b7ad045f

I read the builder's fault table during read-back, before the later instruction to choose blind. My three faults differ from all five listed. I reviewed both commits and the net diff. No base assertion was dropped or relaxed. Only the intermediate red assertion for backlog item 581 was removed. Items 600–603 were outside scope.

From a clean review worktree at the head with existing dependencies, Node 24 and local services, put these files in `data/srv4-s/`. The scripts overwrite their own logs. Run sequentially.

```sh
(cd projects/yaarian && npm run typecheck && npm run lint)
python3 data/srv4-s/run.py green
python3 data/srv4-s/run.py start case order
node data/srv4-s/scan.mjs
python3 data/srv4-s/probe.py
python3 data/srv4-s/compare.py
(cd projects/yaarian && env -u DATABASE_URL -u REDIS_URL YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_srv4s_test node --import tsx ../../data/srv4-s/drop.mjs)
```

Typecheck, lint and 88 touched tests passed. No full suite. The runner sets the specified environment for isolatedDatabase, one worker, no filesystem module cache, and restores each temporary edit in finally. Each changed module wrote a verified unique .loaded marker. Check the Vitest exit recorded in each log. The driver continues through expected failures.

| Fault | Result |
|---|---|
| start, suppress even normal maintenance | 13 app tests stayed green. The normal control in current.log measured five real starts and five clears on head. Separate J5a and erase wiring tests explicitly require normal starts by inspection. |
| case, case-sensitive INSERT | 69 scanner tests stayed green. See 622. |
| order, put kill before setup error | 582 failed on order as expected. |

**Startup.** Migration, era barrier, optional webhook and route setup precede the ping. The earlier of the two flags is closing at 316, after the connection hook at 147 and before closeRequested at 325. It guards maintenance, ring, notice, optional sweep and occupancy, must-end, small-clean and erase. Optional handles are safe to clear or await, and the prebuilt erase loop accepts close before start. Both flags are late for the distinct 620 schedule. compare.py repeats the same probes with base and head app.ts. Both fail the three close-before-ready assertions and pass normal startup. The original after-close 591 passes at head.

**Scan.** Both scanners on both trees found 72 sites in 85 files and zero violations. Across 2,240 cases, 2,398 old messages remained, 192 read-only insert hits were added and 352 notes appeared. The test prints one line per rule and file. The intentional note probe fails with the diagnostic in stdout and the assertion. This is a textual check of literals.

**Shutdown runs on 2026-12-27, UTC−05**, all before 01:42. Log first lines give invocation times.

| Start | Log and result |
|---|---|
| 01:28:42 | sandbox, local access denied before DB tests |
| 01:30:04 | green, all six shutdown cases passed |
| 01:31:20 | order, expected red |
| 01:33:40 | timed, four cases passed. Normal registration took 52 ms and WebSocket opening 14 ms. Both stalls lasted about 5 s. |
| 01:33:58 | slow, expected red with 7.3 s scheduling delay, see 621 |

Five seconds had ample margin here. GitHub runner load was not measured. Promise.race attaches rejection handlers to both contenders. Late stub rejections produced no unhandled errors. All observed child and proxy close events arrived and temporary folders were removed. In 582 the child closed 8 ms after folder cleanup. A genuine failure to deliver SIGKILL could leave a child alive, since the mock signals before throwing. No other processes were stopped. The database had zero clients and was dropped and verified absent (drop.log).
