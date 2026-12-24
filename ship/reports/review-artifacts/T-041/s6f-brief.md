# T-041 S6f: old practice requests are deleted after 24 hours

Yaarian is a friends-first calling app. One person can ask another for a practice call (switched off in the database). A stored request says who asked whom, and when. The user decided (D-470): requests that led to no call are kept for **24 hours**, then deleted.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s6-design.md` (revision 5): sections 5 ("Limits", the key of a create), 7, 10 ("Deleting (S6f)"), 11 (the S6f sentence; its 30 days are replaced by D-470), 12 (test for S6f), 13 row S6f; D-470 and D-449 in `ship/decisions.md`. In the code: `services/backend/src/{db,config,index,app}.ts` (the maintenance pass and how reports are deleted there), `src/talk/{end,routes,facts}.ts`, migrations 026 and 031.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus` (its name is old). **Branch:** new `agent/T-041-s6f-delete-old-requests` from `d9f90d27` (S6c0). Another agent builds the accept on the same commit (`talk/accept.ts`, `talk/facts.ts`, `talk/routes.ts`, `talk/end.ts`, `calls/**`, `services.ts`, one line in `app.ts` and `config.ts`): keep out of these files where you can. `npm run build:shared` in `projects/yaarian` first.

1. **`TALK_REQUEST_RETENTION_HOURS`**, default 24; the config refuses anything below 24 (the limits per day and the repeat of a create need that long).
2. **The existing maintenance pass** deletes requests that have ENDED at least that long ago (by `closed_at`, the database's clock) and led to no call. Never: a pending one, not even an old one (the sweep ends it first); one with a call. In portions, if the pass does so elsewhere; a fault here must not stop the rest of the pass, nor the other way round, and is logged with a fixed word, no ids.
3. **Is an index needed?** Measure with 100,000 old rows; only if the number says so, and then ask me first (a migration needs a free number).
4. **README** of the backend: one sentence, and the sentence that a report somebody sends is kept as before.
5. **Tests**, each with one deliberate fault that turns it red: 24 h minus a moment stays, 24 h goes; every kind of ending; held ones too; pending and accepted ones stay; an account's daily limits and the repeat of a create are the same just before and after the pass; the config refuses 23; a fault in this step leaves the rest of the pass working; the pass beside a create and an ending of the same people (no deadlock).

About 200 lines, half tests; past 260 tell me at that moment. CRITICAL (`talk/**`). No change in `packages/shared`.

**If the design and the code contradict each other, stop and show me both.** Checks: touched files, `talk/**`, lock scans, typecheck, lint, `check.sh`. **One full backend suite at the end, only when no other runs** (look first and in the middle: `pgrep -af "maxWorkers=3"`, `pgrep -af "phone-call-test.ts"`; the accept's builder may need it; wait, do not run beside it). `npm run test:e2e` once.
**Commands:** as in the "Commands" paragraph of `s6a2-brief.md` in the same folder. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way.
**Text** `data/pr-t041-s6f-body.md` (what this brings for users; what changes; tests; results; limits; no results of reviews; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: head, lines, each point with its test, results, what you are not sure of.
