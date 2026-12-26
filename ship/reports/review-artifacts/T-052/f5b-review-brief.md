# Round 2, the repair of F5 (T-048, T-052, T-054; T-055 only for harm), CRITICAL, fresh Opus = O, fresh Astra = S

You wrote none of it. Yaarian is a friends-first app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. F5 was reviewed at `2763e844858103471bc875ec55d253e3600b8046` by one Opus and one Astra. This is a DELTA review: `git diff 2763e844..<head>` (my message names the head; about 130 product lines in 5 files) against the open points of round 1. I read the diff and ran the whole app suite, typecheck and lint.

**Read:** `docs/review-protocol.md`; `docs/lessons.md` Part D; `f5b-brief.md` beside this file (its table is the goal); D-549 in `ship/decisions.md`; `data/reviews/t0{48,52,54}-f5-{astra,opus}.json`. Reproductions: `f5-s/` and `f5-o/`. The builder's report, a claim: `f5b-build/`.

| Task | Old points | New ids O / S | Result file |
|---|---|---|---|
| T-048 | 741 (MAJOR), 742, 730, 731, 733 = 740 | F-T-048-750 to 759 / 760 to 769 | `data/f5b-<who>/t048.json` |
| T-052 | 671 = 662 (MAJOR), 672 = 660 (MAJOR), 661, 663 = 670 | F-T-052-700 to 709 / 710 to 719 | `data/f5b-<who>/t052.json` |
| T-054 | 190, 191, 192, 201 | F-T-054-220 to 229 / 230 to 239 | `data/f5b-<who>/t054.json` |
| T-055 | none; does this diff harm calls, practice or the landing in the chat? | F-T-055-400 to 404 / 405 to 409 | `data/f5b-<who>/t055.json` |

**Do**
1. **The old reproductions, unchanged, at this head.** Each old point: repaired, or what is left with a reproduction.
2. **One thanks for each receipt.** The outbox tells the panels first and the app last, and the first who takes a receipt says it. Is there an order (30 s limit, form left and opened, two forms, a cover, a tab, a chat under a call, sign-out) in which a receipt is said twice or by nobody? Does another listener of `onSent` (a block above all) now act in another order than before, with harm?
3. **The friend memory.** Kept for the sign-in, taken back only by a list asked for later without the friendship. Two profiles, slow and failed lists, a block, a suspension that is lifted, another sign-in: is a chat named where there is none, or a true warning missing?
4. **"Do that first" by message id.** Two messages, success, then a failed second report about the same one; "Try again" from the notice box; the 30 s limit and a late answer; general forms without a message.
5. **Tests that hold nothing:** your own faults in the new product lines, ONE BY ONE, caches off, each proven loaded by a mark in a file.

**Known, not to be reported again:** F-T-048-732 = 743, F-T-054-200 (older than F5, backlog). A finding outside this diff is class pre-existing or out-of-diff and does not fail the gate. Rubric: `docs/review-protocol.md`; a MAJOR needs a broken acceptance criterion or documented behaviour AND a saved reproduction. Wording that you only like better is no finding.

**Rules:** your folder is in my message; `git switch --detach <head>`, then `npm run build:shared` in `projects/yaarian`; leave files that lie there. Touched tests, probes, faults, typecheck; NO full run. No database, no container. One test run at a time, ONE worker; several checks in one script where you can, each script within a minute where the answer allows it. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no subagents; no tracked file stays changed. Scratch only in `data/f5b-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal, cost, tester or legal details.
Write each result file as soon as its task is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`; every old point gets a line; the cause tag `[missing context]` or `[ordinary mistake]` first in `evidence`. Another reviewer looks at the same head: do not look for its results. No read-back: start, and finish with a verdict for each of the four tasks, old points and new findings in one line each, answers to the points above, and what you did not verify.
