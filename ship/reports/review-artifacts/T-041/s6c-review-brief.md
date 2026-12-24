# Review: T-041 S6c0, S6c1a, S6c1b (saying yes to a practice call), fresh Opus, round 1

Yaarian is a friends-first calling app. On the server one person can ask another for a practice call; requests end by "not now", cancel, running out, a block or a closed account. These three slices add the yes: a request becomes exactly one call. All of it is switched off. It is the most delicate part of the feature. You did not write any of it. CRITICAL (`talk/**`, `calls/**`).

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` (revision 5): sections 2, 3, 5, **9 whole**, 10, 12 tests 9, 10, 10c, 11, 13; the builder's brief `s6c1-brief.md`; the texts `pr-t041-s6c0-body.md`, `pr-t041-s6c1a-body.md`, `pr-t041-s6c1b-body.md` (claims to be checked, not facts); the author's scripts `s6c-author/`; D-302, D-407, D-430, D-444, D-464, D-467, D-471, D-472 in `ship/decisions.md`; `data/reviews/t041-s6b1-opus-r1.json`, `data/reviews/t041-s6b2-opus-r1.json`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach 01622cff`, `npm run build:shared` in `projects/yaarian`. Leave `scripts/zz-debug.test.ts` alone.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S6c0 | def77333..d9f90d27 | F-T-041-2061 to 2070 | `data/t041-s6c0-opus-r1.json` |
| S6c1a | d9f90d27..a8c81629 | F-T-041-2071 to 2085 | `data/t041-s6c1a-opus-r1.json` |
| S6c1b | a8c81629..01622cff | F-T-041-2086 to 2100 | `data/t041-s6c1b-opus-r1.json` |

A verdict for each. S6c1a is judged with S6c1b in view: what a promises and only b tests is named in its text.

**Look hardest at**
1. **Exactly one call.** Two yeses at once, from one or two sessions; a yes against a cancel, a sweep, a block, a closing, a sign-out, a friend's ring, another yes that involves one of the two; a repeat after 503. (The full table of orders beside each other is S6c2 and not built; a hole that you find is a finding here all the same.)
2. **The facts at the accept:** every row of the design's table is judged from one statement, after the locks and again behind the INSERT where the design wants it. Is any fact missing, read too early, or read from the wrong person?
3. **What the replies and events tell.** The person who says yes learns nothing about the asker beyond `not_available`; the asker cannot tell a refused yes from no answer (also the times and the length); a held request is 404 for the person asked. Codes in the log: no ids, no content.
4. **Locks and time:** a circle with any other holder (call, account, pair and talk keys, rows); how long the yes holds the row (measured: 12.05 s when the INSERT waits for a call that is never committed) and what a block or a closing does meanwhile (F-T-041-2044): say what you would do, if anything.
5. **The repeat:** no lock on the request, only the session that accepted, the same call while it runs; never a new room or token for somebody who is no longer allowed.
6. **S6c0:** are 2021 to 2027, 2041, 2042, 2043 and 2045 really closed? Status of each in the S6c0 file.
7. **Do the tests hold what the texts promise?** Faults of your own, planted while loading (no source file changed), with `--fsModuleCache=false`.

**Checks:** the slices' test files, `talk/**`, the lock scans, typecheck; files one after the other where they share the closing key. No full backend suite (it was clean at 73790086, two small commits before the head: judge from the diff whether that is enough, and say so).
**Commands:** short plain ones; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way (also not with a script); nobody uses `dcg allow-once`. Scratch only in `data/t041-s6c-opus-r1/` at the root of your folder; leave it there at the end, I copy it first. No fetch, no install, no container, no push, no pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.

**Result files** as in `data/reviews/t041-s6b2-opus-r1.json` (`summary`, `findings`; status open, fixed, not-fixed or regressed; `decision` null). A BLOCKER or MAJOR needs a saved reproduction. If an account limit is near, write what you have into the files first and say what was not looked at.
Finish with: a verdict for each slice, the findings in one line each, your answers to 1 to 7, what you did not verify.
