# Review: T-051 J1 and J1b (one version of app and server for the first outside test), fresh Opus, round 1, CRITICAL

Yaarian is a friends-first calling app. Its reviewed lines (server decisions and deletion, the app, "too old" and connection limits, the server's image) were joined into one branch, tried as a whole, and some small points closed. This branch is what the first people outside will use (friends and chat; calls and practice are switched off). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; D-505 to D-514 in `ship/decisions.md`; `ship/reports/review-artifacts/T-051/j1-brief.md` (what was asked, with the list of points); the finding files named there under `data/reviews/`; the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/pr-t051-j1-body.md` and `pr-t051-j1b-body.md` (claims to be checked).

**Your folder** is in my message: `git switch --detach f6128ce2`, `npm run build:shared` in `projects/yaarian`. Server tests in a database of your own: `YAARIAN_TEST_DATABASE=yaarian_j1opus_test` (you drop it by its full name).

| Part | Diff | New ids | Result file |
|---|---|---|---|
| J1a: the join itself | 0a823f97..d5fb3285: `1b2afaf4` (app line `1c13d761`), `43c5fe33` (`af4b4985`), eleven picks of `fdbfc5f8..422b2983` | F-T-051-181 to 195 | `data/t051-j1-opus-r1.json` |
| J1 points | d5fb3285..7d1b7def | F-T-051-196 to 210 | `data/t051-j1points-opus-r1.json` |
| J1b points | 7d1b7def..f6128ce2 | F-T-051-211 to 220 | `data/t051-j1b-opus-r1.json` |

**Look hardest at**
1. **Is anything lost or doubled by the join?** Make each merge again (`git merge-tree`) and compare; for the picks, compare the image line's own files with `422b2983` and every shared file line by line. Tests that vanished or are skipped; two hooks, handlers or settings that now meet for the first time.
2. **What only shows together:** the order of the hooks (too old, sign-in, limits, code needed) for every route; an app that is too old and has no code; the stop during a deletion, a decision or a registration; `/readyz` with the new limits of connections; staff functions beside the real app's requests; migrations 001 to 038 on an empty and on a filled database, and beside the server that is on `main` now.
3. **With the switches as they will stand for the first test** (`DEPLOY_ENV=staging` or `production` values, invitation required, calls and practice off): start, register with a code, make friends, chat, block, report, sign out, register anew on the same phone, delete, suspend by a staff function. Is anything of calls or practice in reach, on a screen or over the wire? Which settings are missing or wrong would only be seen on the real machine?
4. **F-T-052-162:** "End" may now wait for one try at closing the room: how long at most, what if LiveKit does not answer, how many such waits hold connections or slots?
5. **`test:e2e` of the deletion:** does it show what it says, or does it pass for another reason? Break the server's half and the app's half once each.
6. **The image** `yaarian-backend:first-test` (look and run only; `--rm`, names `yaarian-j1r-...`, 127.0.0.1; no build, pull, prune or `rmi`; nothing of the shared stack is changed): the same code as the branch, start, stop.
7. Each small point: closed as its finding asked? Faults of your own, `--fsModuleCache=false`, own cache folders for the app; prove that each has loaded.

**Checks:** what you touch and its neighbours, typecheck, lint, `test:e2e` once, `test:built` once. No full runs (clean: server 2976, app 3563). One test run at a time, at most 4 workers.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`; every probe with a time limit. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-j1-opus-r1/` at the ROOT of your folder, without links, tool output inside it; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if people used it tomorrow. In the files only findings of T-051 (what belongs to another task goes into the summary with its id); `decision` stays null; status `open`, `fixed`, `deferred` or `regressed`. Write each file as soon as its part is done. Do not stop for a read-back: start, and finish with a verdict for each part, new findings in one line each, your answers, what you did not verify, and in five lines what you would still do before the first person outside uses it.
