# Review: T-041 S6f (old practice requests are deleted after 24 hours), fresh Opus, round 1

Yaarian is a friends-first calling app. One person can ask another for a practice call (switched off). A stored request says who asked whom, and when. The user decided (D-470): requests that led to no call are deleted 24 hours after their end. You wrote none of it. CRITICAL (`talk/**`).

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` sections 5 ("Limits", the key), 7, 10, 11, 12, 13 row S6f; the brief `s6f-brief.md`; the text `pr-t041-s6f-body.md` (claims to be checked); D-449, D-470 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach cad928ee`, `npm run build:shared` in `projects/yaarian`. **Diff:** `d9f90d27..cad928ee` (237 lines). **Findings:** F-T-041-2126 to 2140, result `data/t041-s6f-opus-r1.json`.

**Look hardest at**
1. **Nothing is deleted that is still needed:** the limits per day and per person, the repeat of a create with its key, an open request, one with a call; clock (database), `closed_at` of every ending (sweep, block, closing, "not now", cancel, the late yes that stores `expired`).
2. **Everything is deleted that should be:** a state or an ending that never gets `closed_at`; a row held for ever; does anything else keep the same facts (other tables, logs, events)?
3. **The pass each second:** cost with 100,000 kept rows and none due (author: 12 ms, no index), on the maintenance pool beside its other steps; is it fair to leave the index out?
4. **A row that disappears** between the plain read and the lock: every reader and writer of `talk_requests` on this branch, and in the accept (`git show 01622cff:projects/yaarian/services/backend/src/talk/accept.ts`, reviewed by somebody else at the moment, context only). The reply 404 also for somebody who has signed out in that window (the author's own doubt): does it matter?
5. **A fault here and the rest of the pass**, both ways; the log word carries no id.
6. **Do the tests hold what the text promises?** Faults of your own, planted while loading, with `--fsModuleCache=false`.

**Checks:** `talk/**`, the lock scans, the tests of the maintenance pass, typecheck. No full backend suite (clean at this head). Another reviewer tests in the same database (folder t-041-197-review-astra): look first (`pgrep -af vitest`), repeat alone what turns red beside another run.
**Commands:** short plain ones; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s6f-opus-r1/` at the root of your folder; leave it there, I copy it first. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result file** as `data/reviews/t041-s6b2-opus-r1.json` (`summary`, `findings`; status open; `decision` null). A BLOCKER or MAJOR needs a saved reproduction.
Do not stop for a read-back: start, and finish with the verdict, one line for each finding, your answers to 1 to 6, what you did not verify.
