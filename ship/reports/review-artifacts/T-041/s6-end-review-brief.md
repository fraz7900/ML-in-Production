# Review: the last server slices of practice calls (T-041 S6d1, S6d2, S6d3, S6e2) and their joining, fresh Opus, round 1

Yaarian is a friends-first calling app. On the server one person can ask another for a practice call; a yes makes exactly one timed call. Everything up to the yes beside all other acts (S6c2) and the personal switch (S6e1) is reviewed. These are the last four slices; together with their merge they are the whole server part. All of it is switched off. CRITICAL (`talk/**`). You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` sections 5 ("Limits"), 8, 9, **11**, 12 tests 6b and 15, 13; the briefs `s6d1-brief.md`, `s6d2-brief.md`, `s6d3-brief.md`, `s6e2-brief.md`; the texts `pr-t041-s6d1-body.md`, `-s6d2-body.md`, `-s6e2-body.md` and, in the author's folder, `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/pr-t041-s6d3-body.md` (claims to be checked); `data/reviews/t041-s6c1c-opus-r1.json`, `-s6c2-opus-r1.json`; D-407, D-444, D-470, D-480, D-481 in `ship/decisions.md`; the measurement in `s6d2-author/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach d4d34c3b`, `npm run build:shared` in `projects/yaarian`. Leave `scripts/zz-debug.test.ts` alone.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S6d1 the whole way (tests) | 10470d80..2d2ae30b without the merged `00a94fb6` | F-T-041-2431 to 2438 | `data/t041-s6d1-opus-r1.json` |
| S6d2 real LiveKit, README, measurement | 2d2ae30b..9b0e0573 | F-T-041-2439 to 2445 | `data/t041-s6d2-opus-r1.json` |
| S6e2 30 shown a day | 00a94fb6..e5bf6643 without the merged `10470d80` | F-T-041-2446 to 2452 | `data/t041-s6e2-opus-r1.json` |
| S6d3 open points, and the joined head | 9b0e0573..d4d34c3b (merge of `e5bf6643` included: is anything lost?) | F-T-041-2453 to 2460 | `data/t041-s6d3-opus-r1.json` |

In the last file also the status of 2176 to 2178 and 2188 to 2192; in S6e2's that of 2237, 2238, 2241, 2242.

**Look at**
1. **S6d1:** does each of the eight endings really start from a call made by asking and a yes, and does a row fail for the reason that it names? Is a way to end, or a thing that the other person could learn from it, missing?
2. **S6e2:** the number is exact under two askers at once; only shown ones count, by the account and never the line; the asker cannot tell it (reply, event, reads, time, a second try); the count and the deletion after 24 hours do not disturb each other.
3. **S6d3:** the limit of the repeated yes: what is left when it strikes; is running a half again (three tries at most) an honest repair of an unsteady test, or does it hide a fault?
4. **S6d2:** is the README right for an operator who has never seen this (switching on and off, what must hold before, what to do before a rollback)? Does practice stay off everywhere outside the script's own database? Do the numbers carry D-481 (10 and 3 connections stay)?
5. **The whole server part:** read section 11 of the design once more against this head: which condition for switching on is met, which is open, is any forgotten? A short table.
6. A few faults of your own, planted while loading, with `--fsModuleCache=false`.

**Checks:** `talk/**`, the lock scans, the migration tests, the shared package, typecheck. No full backend suite and no `test:e2e` (both clean at this head: 2537 passed). One test run at a time, no load.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s6-end-opus-r1/` at the root of your folder; leave it there until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.

**Result files** as `data/reviews/t041-s6c2-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. If an account limit is near, write what you have into the files first and say what was not looked at.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
