# T-052 F6f S

Use a fresh worktree at the recorded head with Node 24, existing locked dependencies, local PostgreSQL and Redis, and no yaarian_f6fs_test. Copy only the review scripts and config into data/f6f-s. Run from the root in order. Setup requires a new clean directory. Each database batch creates and drops yaarian_f6fs_test without force. The build suite also manages its own randomly named database.

```sh
node data/f6f-s/setup.mjs
node data/f6f-s/run.mjs clean
node data/f6f-s/run.mjs faults
node data/f6f-s/run.mjs build
node data/f6f-s/run.mjs compiled
TSX_DISABLE_CACHE=1 TMPDIR=$PWD/data/f6f-s node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/f6f-s/line.mts
```

Setup archives only Yaarian, links installed packages without old caches and builds shared. Vitest runs serially with one worker, cache and fsModuleCache off. clean.log records the absence of backend dist before and after 63 tests. faults.log shows three prior failures without dist, then the symlink and silent-list failures separately and a passing query trace. See marks.log for the link, catch and SQL.

build.log starts with a stale exit 42 and ends with six passes. compiled.log compares current and prior tests on the same faulty build. Only the prior dry-run assertion fails with 42. marks.log distinguishes the loaded JS and TS entries. line.log records a successful line read, deferred commit failure and warning with erasing off. The trigger exists only in this fixture.
