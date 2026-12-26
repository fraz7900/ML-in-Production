# Review: the server's two last lines joined, "ready" and the stop (T-051 J3a, J3b), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. J3a joins the switch for friend calls (J2) with the points of the second reviewer's first group (A1) and settles their small findings. J3b repairs two serious findings about readiness and the stop. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-516, D-526, D-527, D-530 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-051/j3a-brief.md`, `j3b-brief.md`; the results `data/reviews/t051-a1points-astra-r1.json` (FAIL, 346), `t051-h1h2-astra-r1.json` (FAIL, 331), `t051-h12a-`, `t051-h15-`, `t051-h15b-`, `t051-h1e-`, `t051-j1-`, `t051-j2a-`, `t051-j2b-astra-r1.json`, `t051-a1-opus-r1.json`, `t051-j2a-opus-r1.json`, `t051-j2b-opus-r1.json`; reproductions `T-051/astra-a3/`, `T-051/astra-a8/`; the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/pr-t051-j3a-body.md` and `pr-t051-j3b-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach cd53900f`, `npm run build:shared` in `projects/yaarian`. Own test database `YAARIAN_TEST_DATABASE=yaarian_j3opus_test` (you drop it by its full name).

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| J3a (CRITICAL `auth/**`) | 819bb174..7b1ad38e (with the merge b13ab4db of ea314bd8) | F-T-051-346 (MAJOR), 347, 348, 266 to 269, 281 to 283 | F-T-051-401 to 412 | `data/t051-j3a-opus-r1.json` |
| J3b (CRITICAL `calls/**`) | 7b1ad38e..cd53900f | F-T-051-331 (MAJOR), 326 (MAJOR), 311, 321, 327, 336, 371, 384, 391 | F-T-051-413 to 425 | `data/t051-j3b-opus-r1.json` |

**Look hardest at**
1. **346:** nothing half closed is ever stored, whatever is thrown, when and by whom, in every use of the guard; is anything good rolled back now that was kept before?
2. **331:** no answer older than its own second ever makes the server ready; and the other way: does a healthy server under load now fall out of service for a moment (a pause of the event loop of 1 to 3 s, a slow disk, a garbage collection)? What does the front door do then with a single server?
3. **326:** sign-ins to the events socket at every moment of a stop; the list of places that take a connection after their close: is it whole?
4. **384:** no room for a practice call while practice is off; a call that is running, a clean-up, a switch turned on again: unchanged?
5. **283, 391, 281:** the start refuses what it should and nothing that worked before: every setting of the README's block, a secret that holds `<` for a good reason, hosts in upper case, with a port, an address instead of a name.
6. The proposal of the builder: the limit for the sign-in to the events socket from 10 to 30 seconds, the same as a request. What does it cost if somebody opens many and leaves them? Your recommendation.
7. **336:** `check:image` with a migration missing, changed, or one too many (try it with a small stand-in, no new image).
8. The joining: nothing of J2 or of the A1 points is lost. Faults of your own, `--fsModuleCache=false`, each proven loaded.

**Checks:** the touched tests and their neighbours, lock scans, start and stop, typecheck, lint of the changed files. No full run (clean: 3019). One test run at a time, at most 3 workers; others run tests too. Docker only `image inspect` of `yaarian-backend:first-test-2`. Scratch only in `data/t051-j3-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Only ids of T-051 in the files. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
