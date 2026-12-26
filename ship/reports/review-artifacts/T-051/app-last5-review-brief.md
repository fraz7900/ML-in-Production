# The joined app once more: A7r, A7s and P2 (T-048, T-052, T-054, T-055), CRITICAL, fresh Opus = O, fresh Astra = S

You wrote none of it. Yaarian is a friends-first app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. The app stood at `de22ac49`; two reviewers failed it. Since then came the last narrow repair (A7r, A7s, D-269) and one new slice (P2). My message names the joined head, `agent/T-051-app-last5`; I ran the whole app suite there.

**For the old MAJORs this was the last pass: one that is still open goes to the user as a question.** So for each of them say "repaired" or give a reproduction and the smallest thing that remains.

**Read:** `docs/review-protocol.md`, `docs/lessons.md` Part D; the brief of the repair `a7r-brief.md` and the row P2 of `small-slices-2026-12-26-brief.md` beside this file; `ship/decisions.md` D-269, D-533, D-538, D-540, D-549; `data/reviews/t048-`, `t052-`, `t054-`, `t055-last3-astra-r2.json`, `t052-`, `t054-last4-opus-r3.json`, `t055-app-astra-r1.json` (153). Reproductions: `T-051/last3-astra/`, `T-051/last4-opus/`, `T-055/astra-a14/a14.test.ts` under `ship/reports/review-artifacts/`.

| Task | Old points | New ids O / S | Result file |
|---|---|---|---|
| T-048 | 565, 662, 579 (MAJOR), 663, 628, 661, 681, 566, 580 | F-T-048-690 to 699 / 700 to 709 | `data/t048-last5-<who>.json` |
| T-052 | 497 = 516, 517 (MAJOR), 518, 519, 536, 456, 457 | F-T-052-630 to 639 / 640 to 649 | `data/t052-last5-<who>.json` |
| T-054 | 73 (MAJOR), 136 = 121, 137, 138, 139, 75 | F-T-054-146 to 155 / 156 to 165 | `data/t054-last5-<who>.json` |
| T-055 | 206 (MAJOR), 153 (MAJOR, app part) | F-T-055-300 to 309 / 310 to 319 | `data/t055-last5-<who>.json` |

**Do**
1. **The reviewers' reproductions, unchanged, at this head.** Where a sentence in one differs from the table in `a7r-brief.md`, the table wins.
2. **Refusals (565, 662).** The rule stands in `a7r-brief.md` and `client-sync.md`. Every order of: a request sent, a proof (active answer, accepted connection), the 403, a status question already out (asked before or after the 403), its answer, no answer, the two repeats, the watch, sign-out, a new sign-in. Never: a person who is suspended stays in the app because a doubt was dropped; a person who is not suspended is barred by an old answer; a storm of questions; a timer that outlives its sign-in.
3. **Drafts (579).** Several messages of one person, the form without a message, the call and the practice card; typed, emptied, sent, refused, answered late, closed, another place opened with the words of the first. Words are never lost, never sent for another message, never left after sign-out.
4. **The late "thanks" (661).** Said once, in chat and on every tab, never beside an open form of another person, gone after a change of screen, again for a second report. Is it said to a screen reader?
5. **Search and profile (497, 536, 73, 136 to 138).** Pages against refreshes in every order; a second visit to somebody already asked while the list loads, fails, is old; accept, decline, block and sign-out in between; is a hello ever hidden for good from somebody to whom it could be sent?
6. **Landing (153, 518, P2).** The chat opens from the answer with 0, 1, 199, 200, 201 friends; a list asked for before the accept never closes it; one asked for later that does not hold it does; an answer without the friendship (older server) as before; the tab left, a cover, a lost answer; a hello (no question) still opens no chat. Does the numbering of the readings in `SignedInApp.tsx` agree with `LoaderStore` when a reading fails, is silent, or answers out of order?
7. **206:** Back and a change of tab in the same turn as Save.
8. **The joining:** `SignedInApp.tsx` was changed by all three. Anything lost, doubled, or in a wrong order?
9. **Tests that hold nothing:** your own faults in the new product lines, ONE BY ONE, caches off, each proven loaded; the builders' tables are claims (`data/pr-t051-a7r-body.md`, `data/pr-p2-body.md` in `t-033-200-review-opus`, `data/pr-t051-a7s-body.md` in `t-039-194-review-astra`, folders under `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`).

**Rules:** your folder is in my message; `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`; leave files that lie there. Touched tests, probes, faults, typecheck; NO full run. No database, no container. One test run at a time, ONE worker; several checks in one script where you can. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/last5-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
Write each result file as soon as its task is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`; every old point gets a line. A BLOCKER or MAJOR needs a saved reproduction. No read-back: start, and finish with a verdict for each of the four tasks, old points and new findings in one line each, answers to the nine points, what you did not verify.
