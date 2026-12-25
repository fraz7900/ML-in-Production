# Review: T-051 A1 points (server, CRITICAL `auth/**`) and two sentences of the access contract, fresh Opus, about 200 lines

Yaarian is a friends-first calling app. The second reviewer (Astra) passed invitation codes and the closing function and left nine small points; these commits close them. You wrote none of it. **Your seat has little left this week: read narrowly, short runs, a short answer.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-051/a1-fix-brief.md`; the findings in `data/reviews/t051-h10-astra-r1.json`, `t051-h10-0-astra-r1.json`, `t052-e2-astra-r1.json`, `t052-e2b-`, `t052-e2c-astra-r1.json`, and F-T-051-237 in `t051-h12b-astra-r1.json`; the rubric in `docs/review-protocol.md`; the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/pr-t051-a1-body.md`.
**Your folder** is in my message: `git switch --detach ea314bd8`, `npm run build:shared` in `projects/yaarian`. Own test database: `YAARIAN_TEST_DATABASE=yaarian_a1opus_test` (you drop it by its full name).

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| Contract | f6128ce2..0d21de63 | F-T-051-356 to 358 | `data/t051-h10-0c-opus-r1.json` |
| Points | 0d21de63..ea314bd8 | F-T-051-346 to 355 | `data/t051-a1-opus-r1.json` (F-T-052-211, 221, 226, 227 with their status in its summary) |

**Look hardest at**
1. **226:** no order of claim, wait, restart and a second registration of the same phone can lose or keep a code wrongly; no endless restart.
2. **T-052-211:** errors from `between` of every kind, with and without a budget; the replacement (a taken handle: 409, everything back) as before.
3. **T-052-227:** the 503 in the one error handler: which errors does it catch besides a full pool, is any real fault now hidden as "too busy", and what does the log say?
4. **237:** `Vary` and `no-store` on which answers now; does any route lose a header of its own, does the app or the WebSocket mind?
5. **T-052-226:** the proof bound to its marker: nested and retried transactions.
6. Two or three faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** the touched tests, `auth/**`, budget, db, client version, the lock scans, typecheck, lint of the changed files. No full run (clean: 2984). One test run at a time, at most 3 workers.
**Commands and the way to finish** as in `h10-h12a-review-brief.md` beside this file: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around. Scratch only in `data/t051-a1-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. Only findings of T-051 in the files; `decision` null. No read-back: start, and finish with the verdicts, the status of the nine points, new findings in one line each, what you did not verify.
