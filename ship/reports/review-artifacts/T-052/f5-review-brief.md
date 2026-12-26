# Review of F5: five small app points and the true sentences about erasing (T-048, T-052, T-054; T-055 unchanged), CRITICAL, fresh Opus = O, fresh Astra = S

You wrote none of it. Yaarian is a friends-first app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. The joined app stood at `652270b8902dd593a2d528c4d9c0e8050e958a21` and was reviewed there by one Opus and one Astra. Review ONLY what came after it: `git diff 652270b8..<head>` (my message names the head; about 130 product lines in 12 files). Decided: D-562, question 55 (a). I read the diff and ran the whole app suite, typecheck and lint.

**Read:** `docs/review-protocol.md`; `docs/lessons.md` Part D; `f5-brief.md` beside this file (its tables are the goal); `e6-design.md` section 7 beside this file (the agreed sentences); D-549 and D-562 in `ship/decisions.md`; `docs/client-sync.md` sections 1 and 5; `data/reviews/t0{48,52,54,55}-a7u-*.json` (for T-048 Opus the `-corrected` one). Reproductions: `../T-051/a7u-o/` and `../T-051/a7u-s/`. The builder's report, a claim: `f5-build/`.

| Task | Old points | New ids O / S | Result file |
|---|---|---|---|
| T-048 | 579 rest (MAJOR), 710 | F-T-048-730 to 739 / 740 to 749 | `data/f5-<who>/t048.json` |
| T-052 | none open; Part 2, the sentences | F-T-052-660 to 669 / 670 to 679 | `data/f5-<who>/t052.json` |
| T-054 | 73 rest (MAJOR), 147 rest, 170 | F-T-054-190 to 199 / 200 to 209 | `data/f5-<who>/t054.json` |
| T-055 | none open; does this diff harm calls, practice or the landing in the chat? | F-T-055-360 to 369 / 370 to 379 | `data/f5-<who>/t055.json` |

**Do**
1. **The old reproductions, unchanged, at this head.** For each old point: repaired, or what is left with a reproduction.
2. **Drafts (`safetyOutbox.ts`).** The tie is now the draft object, not equal words. Several places, the same words, erased, typed again, sent, refused, closed in every order: are words ever lost, kept after Close where they were typed, or sent for another message?
3. **Asked requests (`askedRequests.ts`, `ProfileScreen.tsx`, `SignedInApp.tsx`).** The memory hangs on the scope; a suspension drops only the sends under way; sign-out empties it. Suspension during a send, lifted, answered late; a list asked for before, answered after; two profiles of one person; another sign-in. Is a hello ever offered twice, or hidden for good from somebody to whom it could be sent?
4. **The late thanks.** Said once, on iOS and on Android (there the live line is mounted empty and filled after), also under a cover, with a second report, and with a form that opens and closes.
5. **The sentences.** Word for word as in section 7, before and after, each its own element, with the server's date. The block question names the chat only where there is one to lose: a chat that is not gone, and a profile whose last answered list holds an accepted request in either direction (a friendship ends only by a block or a deleted account). Is anything said there false, or is a true warning missing where a chat is lost? The advice "do that first" goes away while and after this message is being reported. Small phone, big letters, the screen reader.
6. **`Notice separateLines` (`ui/kit.tsx`)** splits one text into several live lines. Does any other notice change through it?
7. **Tests that hold nothing:** your own faults in the new product lines, ONE BY ONE, caches off, each proven loaded.

A finding outside this diff is class pre-existing or out-of-diff. Rubric: `docs/review-protocol.md`; a MAJOR needs a broken acceptance criterion or documented behaviour AND a saved reproduction. Wording that you only like better is no finding: the sentences are decided.

**Rules:** your folder is in my message; `git switch --detach <head>`, then `npm run build:shared` in `projects/yaarian`; leave files that lie there. Touched tests, probes, faults, typecheck; NO full run. No database, no container. One test run at a time, ONE worker; several checks in one script where you can. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no subagents; no tracked file stays changed. Scratch only in `data/f5-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal, cost, tester or legal details.
Write each result file as soon as its task is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`; every old point gets a line; the cause tag `[missing context]` or `[ordinary mistake]` first in `evidence`. No read-back: start, and finish with a verdict for each of the four tasks, old points and new findings in one line each, answers to the seven points, what you did not verify.
