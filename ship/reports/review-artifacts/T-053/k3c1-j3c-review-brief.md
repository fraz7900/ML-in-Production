# Review: who gets in with a code, and small server points (T-053 K3c1, T-051 J3c), fresh Opus

Yaarian is a friends-first calling app; the first outside test is by invitation. K3c1 (CRITICAL `auth/**`) gives staff the functions to make invitation codes, codes that are LINKED to a lost account, and to close an account at its owner's wish. J3c settles six small points of an earlier review and raises one limit. Both are by another model (Gemini). You wrote none of it. **What must never happen: somebody who was blocked, suspended or banned comes back past it; an account is closed that its owner wanted; a code lets two in.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `docs/threat-model.md`; in `ship/decisions.md` D-349, D-350, D-356, D-498, D-502, D-506, D-509, D-526, D-530; `ship/reports/review-artifacts/T-053/k3c-brief.md` (only K3c1), `T-051/j3c-brief.md`; the contracts `packages/shared/src/access.ts`, `auth.ts`; `data/reviews/t051-j3a-opus-r1.json`, `t051-j3b-opus-r1.json`; the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/pr-t053-k3c1-body.md` and `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/pr-t051-j3c-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach` to the head you judge, `npm run build:shared` in `projects/yaarian`. Own test database `YAARIAN_TEST_DATABASE=yaarian_k3copus_test` (you drop it by its full name).

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| K3c1 | 7469e817..43c8b1d5 (with the plain merge of 15a85acf) | the brief, and the orchestrator's additions below | F-T-053-531 to 545 | `data/t053-k3c1-opus-r1.json` |
| J3c | 15a85acf..5053212d | F-T-051-401 to 403, 413 to 415, 311 | F-T-051-451 to 460 | `data/t051-j3c-opus-r1.json` |

**Additions to the brief of K3c1:** a code names the newest closed account of its line; two codes for one account: the first wins, the second gets 403 and is not used up; the limit of used accounts does not refuse a linked registration; a phone that has a living account uses no code; order of locks: code row, account key, rows; a block that lands on the old account after the registration holds by `lineBlockedSql` (`db.ts`).

**Look hardest at**
1. **Every pair at the same moment,** with real locks: two registrations with one code, with two codes for one account, from one phone and from two; the making of a code beside a use, a closing, a deletion, a suspension, a block, an ordinary replacement of the same line; `closeForPerson` beside a call, a message, a deletion by the person, a second `closeForPerson`. Is the order of locks really free of a circle?
2. **What the old account brings and what it does not:** blocks both ways, restrictions with their end, the line; never friends, chats, requests, the old sign-in, a suspension or ban that should have stopped it. A line with three accounts; an account that was deleted while it was suspended; a handle that is held.
3. **What an outsider learns:** times and answers of good, linked, used, expired and wrong codes; a code in a log, an error, the staff log; who can find out that a code was linked.
4. **A code that goes wrong:** `unsure`, a lost answer, a registration that fails late: is a code lost, or used twice; what does the staff person see?
5. **closeForPerson:** the same for others as a block, by what and when, also from another process; the row of 038; the person's own app.
6. **J3c:** quoted placeholders refused and no good secret; the 30 seconds and a stop within the time that the README names; the tests of 402, 403, 413, 414, 415 hold what they say. Two tests of `upgrade.test.ts` now take 60 and 33 seconds: is that needed, can they prove the same in less?
7. Faults of your own, `--fsModuleCache=false`, each proven loaded.

**Checks:** `auth/**`, `staff/codes`, close and delete, the lock scans, migrations on a filled database, the touched tests of J3c, typecheck, lint of the changed files. No full run. One test run at a time, at most 2 workers: the computer is short of memory. Scratch only in `data/t053-k3c1-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Only ids of the file's own task. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
