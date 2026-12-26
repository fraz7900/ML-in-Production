# The last small app repair A7u (T-048, T-052, T-054; T-055 unchanged), CRITICAL, fresh Opus = O, fresh Astra = S

You wrote none of it. Yaarian is a friends-first app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. The joined app stood at `d39141f37b835e3ddd2fc26f28951e9687c4af68` and was reviewed there in full by one Opus and one Astra. This is a review of ONLY what came after it: `git diff d39141f3..<head>` (my message names the head; +114/-49 product lines in 7 files). The user allowed this one more repair and this one review (D-554, D-555). I read the diff and ran the whole app suite.

**Read:** `docs/review-protocol.md`; `docs/lessons.md` Part D; `a7u-brief.md` beside this file (its table is the goal); D-549 and D-554 in `ship/decisions.md`; `docs/client-sync.md` sections 1 and 5; `data/reviews/t0{48,52,54}-last5-{O,astra}.json`. Reproductions: `last5-opus/` and `last5-astra/` beside this file.

| Task | Old points | New ids O / S | Result file |
|---|---|---|---|
| T-048 | 579 (MAJOR), 662 = 692 (MAJOR), 700 = 694 (MAJOR), 690, 691, 693 | F-T-048-710 to 719 / 720 to 729 | `data/t048-a7u-<who>.json` |
| T-052 | 640 = 631 (MAJOR), 630, 632 | F-T-052-650 to 659 / 660 to 669 | `data/t052-a7u-<who>.json` |
| T-054 | 73 = 146 (MAJOR), 147, 148 | F-T-054-170 to 179 / 180 to 189 | `data/t054-a7u-<who>.json` |
| T-055 | none open; does this diff harm the landing in the chat, or anything of calls and practice? | F-T-055-340 to 349 / 350 to 359 | `data/t055-a7u-<who>.json` |

**Do**
1. **The two reviewers' reproductions of the old points, unchanged, at this head.** Older tests were changed with my yes: `a7rSearchProfile.test.ts`, `a7sRound2.test.ts`, and the pretend data of the walk (`walk.test.ts`, `test-support/realApp/world.ts` line 45: the person who asked me is no longer the one I send a hello to). Is what they held before still held?
2. **Status questions (`authController.ts`).** The count of questions under way is now one object per sign-in. Orders: old question never answered, answered late, failing late, after sign-out, after a new sign-in with the same person or another. Never: a doubt swallowed, a number below zero, a second question beside a running one of the same sign-in, a timer that outlives its sign-in, a storm. `liftMark` no longer goes back to 0 with a new sign-in: right?
3. **Asked requests (`askedRequests.ts`, `ProfileScreen.tsx`, `SignedInApp.tsx`).** The memory begins at the tap, can be watched by every open profile, and ends when the scope closes. The profile that sends shows its offer, disabled and busy, until the answer (F-T-054-74); every other one offers nothing from the tap on. Two profiles of one person, tap, failure, conflict, a list asked for before or after the answer, back and again, sign-out during a send, another sign-in, a suspension that comes and goes (`suspend` closes what the scope owns: what happens to the memory then, and is it made again?). Is a hello ever hidden for good from somebody to whom it could be sent, or offered twice?
4. **Drafts (`safetyOutbox.ts`, `ReportPanel.tsx`).** Close gives up only the text shown at that place; a second Close gives up nothing; words are never lost, never sent for another message, never left after sign-out.
5. **Search (`DiscoveryScreen.tsx`).** A dropped page and a refresh that is due, in every order; no doubled load, no endless one.
6. **The late thanks:** said once after another form closes, and spoken.
7. **Tests that hold nothing:** your own faults in the new product lines, ONE BY ONE, caches off, each proven loaded. The builder's table is a claim: `data/pr-t051-a7u-body.md` in the folder `t-039-194-review-astra` under `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`.

A finding outside this diff is class pre-existing or out-of-diff. Every old point gets "repaired", or a reproduction and the smallest thing that remains.

**Rules:** your folder is in my message; `git switch --detach <head>`, then `npm run build:shared` in `projects/yaarian`; leave files that lie there. Touched tests, probes, faults, typecheck; NO full run. No database, no container. One test run at a time, ONE worker; several checks in one script where you can. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/a7u-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
Write each result file as soon as its task is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`; every old point gets a line. A BLOCKER or MAJOR needs a saved reproduction. No read-back: start, and finish with a verdict for each of the four tasks, old points and new findings in one line each, answers to the seven points, what you did not verify.
