# Review: T-052 E2c (last points of the closing function, CRITICAL `auth/**`) and T-051 H1e (npm itself prunes the image), fresh Opus, two delta reviews

Yaarian is a friends-first calling app. You wrote none of it. Only these commits are judged.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; the briefs `ship/reports/review-artifacts/T-052/e2c-brief.md` and `T-051/h1e-brief.md`; `data/reviews/t052-e2b-opus-r1.json` (81 to 85) and `t051-h1d-opus-r1.json` (151 to 154); probes in `ship/reports/review-artifacts/T-052/e2b-opus-r1/` (`proof`, `neighbour`, `scan`, `wire`) and scripts in `T-051/h1d-opus-r1/`: use them again; the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/pr-t052-e2c-body.md` and `t-039-194-review-opus/data/pr-t051-h1e-body.md`.

**Your folder** is in my message; `npm run build:shared` in `projects/yaarian` after each switch.

| Slice | Diff | Old points | New ids | Result file |
|---|---|---|---|---|
| E2c | 7c7fb6df..e79eaed1 | F-T-052-81 to 85 | F-T-052-96 to 105 | `data/t052-e2c-opus-r1.json` |
| H1e | a3d5e412..422b2983 | F-T-051-151 to 154 | F-T-051-171 to 180 | `data/t051-h1e-opus-r1.json` |

**Known, no finding:** `scripts/prune-runtime.mjs` is still in the tree, unused: its removal waits for the user (D-508).

**Look hardest at**
1. **E2c:** a key after COMMIT, ROLLBACK, an error in COMMIT, a broken connection, a retry of the transaction, a client that goes back to the pool and comes again; a hand-made or copied object; two transactions beside each other. Is any key refused that is good? What do `transact` and `transactWithin` do differently now for ALL their callers (the whole server goes through them): an error inside, a throw in the marking itself, order, cost?
2. **E2c, the budget mark** inherited by wrappers: on the right object, gone when the client is used again?
3. **E2c, 83** is words only: right as words?
4. **H1e:** `npm prune` with the image's own npm: is the result bound to the lockfile, offline, repeatable, and would a later npm do something else silently? Does `check:image` really read what the image has and what the lockfile says (optional, peer, platform packages; a package twice in two versions; the shared workspace)? Your own wrong image is not needed: change a copy of the lists.
5. Three or four faults of your own for each, `--fsModuleCache=false`; prove that each has loaded.

**Docker,** only for H1e: look at `yaarian-backend:t051-h1e` (inspect, history), run containers of it with `--rm` and a name of your own (`yaarian-h1er-<something>`), 127.0.0.1 only. No build, no pull, no other image or container, no prune, no `rmi`; an empty client config in your scratch if the user's names a missing helper.
**Checks:** the slices' tests, `auth/**`, `staff/**`, budget, db, the lock scans; `check:image`; typecheck, lint of the changed files. No full run (clean: E2c 2842). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; two other agents run server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`; every probe with a time limit. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t052-e2c-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made. Databases and schemas that you make are dropped by you, by full name. No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. A finding's id must belong to the task of its file. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers in short, what you did not verify.
