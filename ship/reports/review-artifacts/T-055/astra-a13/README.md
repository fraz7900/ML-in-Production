# T-055 b1 A13 probes at 6296d1a4

Reproduce from the worktree root at 6296d1a4, with its locked dependencies, the shared package built, and local development Postgres and Redis running. Copy review.test.ts, review.config.mjs and run.mjs here under data/astra-a13. In a fresh scratch directory prepare just the base sources.

```sh
mkdir -p data/astra-a13/old
git archive 7469e817 projects/yaarian/services/backend/src projects/yaarian/services/backend/migrations projects/yaarian/packages/shared/src | tar -x -C data/astra-a13/old
ln -s ../../projects/yaarian/node_modules data/astra-a13/node_modules
node data/astra-a13/run.mjs
```

The runner creates yaarian_astra_a13_test and drops it at the end. It refuses to reuse an existing database. One Vitest worker at a time. The config resolves the base server's shared imports to the base contract. Both apps use the same migrated schema. The first run includes the three changed tests. Seven separate runs change only the loaded head code in memory, with the module cache disabled. The marker for each fault must be printed by the loaded module.

The last three probes assert the observed problems so that a passing run reproduces them.

* F-T-055-126. Before the new question the base list returns 200. Once the head stores ask_song, both lists on the base return 500, accepting there returns 500 and leaves the request pending, and accepting on head does not restore the base lists. An unknown prompt seeded on head also costs the lists, even after blocking. This differs from an unknown opener, which is safely omitted.
* F-T-055-127. Give the recipient 200 older active friendships, accept a new question, and compare both lists. The sender sees the new opener. The recipient gets 200 older items and no new friendship.

