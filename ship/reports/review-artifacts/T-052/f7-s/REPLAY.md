# T-052 F7 Astra review

Run from the worktree root at f83d26758142630397f90f84ed219a2e63260e02 with the supplied Node 24 dependencies, loopback services and a private yaarian_f7s_test. The runner checks edited sources against HEAD, writes a load marker, uses one Vitest worker with --no-fsModuleCache and restores each file in finally with byte comparison. Use a clean worktree. Run sequentially.

```sh
(cd projects/yaarian && npm run build:shared)
(cd projects/yaarian/services/backend && env -u DATABASE_URL -u REDIS_URL YAARIAN_TEST_DATABASE=yaarian_f7s_test YAARIAN_DB_TESTS=1 ../../node_modules/.bin/vitest run --maxWorkers=1 --no-fsModuleCache src/safety/erase/f7-story.test.ts src/safety/erase/f7-clock.test.ts)
(cd projects/yaarian && npm run typecheck && npm run lint)
node data/f7-s/replay.mjs lost.raw lost lost.probe
node data/f7-s/replay.mjs truncated.control truncated truncated.probe
node data/f7-s/replay.mjs caller.control caller.probe caller
node data/f7-s/replay.mjs early never suspension caller.older
git status --short
projects/yaarian/node_modules/.bin/tsx data/f7-s/drop.mjs
```

Read runs.log and the per-run .log and .loaded files. The runner records each Vitest exit and continues through expected failures. See coverage.md for the ten cases and fixture limits.

- **850**. In the erase-first test the first refused report instead waits 320 ms and exits the transaction without inserting. The route then sends 204. lost.raw leaves the test unchanged and logs the advisory waiter inside the route. lost adds a response and row-count trace. Both pass. lost.probe checks refusal before the waiter recheck and fails. Require refusal and no stored row whenever the report runs, including a timed-out attempt. Keep the separate requirement for a fully observed overlap.
- **851**. truncated drops the oldest message on GET. Cases 2 and 9 pass. The control and probe add a two-item assertion after lift. It passes clean and fails under the fault.
- **852**. caller uses the caller as the cutoff subject. F7 passes. The control and probe reverse the ring and decline for case 1. Clean passes, then both deletion positions return 204 instead of 404 while block still refuses. caller.older excludes F7.
- **Other faults**. early substitutes friendship start for block time. never excludes message-free chats from the first candidate scan, stranding an unfinished opener after a restart. suspension treats a suspension as a permanent end after a day's grace. Each runs both F7 files.
