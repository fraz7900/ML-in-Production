# Round 2: the joined app for the first test, `258e6b2f` (fresh Opus = O, fresh Astra = S)

You wrote none of it. Yaarian is a friends-first calling app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. This is a DELTA review (`docs/review-protocol.md`): did the repairs close the old findings, what did they break, and do they agree with each other.

**Read:** `docs/review-protocol.md`; `ship/decisions.md` D-528, D-529, D-533, D-534, D-538, D-540, D-549; the briefs `T-052/a7n-a7p-brief.md`, `T-055/b9-brief.md` under `ship/reports/review-artifacts/`; the findings below in `data/reviews/`. The builders' texts are claims: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/pr-t051-app-last3-body.md` (what is joined, older tests that were changed), `pr-t055-b9-body.md`, `pr-t055-b9b-body.md`, `pr-t054-l5-body.md`; `t-041-s3b-call-kind/data/pr-t048-a7n-body.md`, `pr-t055-b10-body.md`; `t-039-194-review-astra/data/pr-t052-a7p-body.md`.

| Part | What | Points | Ids O / S | Result file |
|---|---|---|---|---|
| T-048 | report form, Block, clocks, late refusal (A7k, A7k2, A7n1 to 3) | 565, 576 to 579, 626 (MAJOR), 561 to 564, 566, 580, 391, 616 to 618, 627 to 630, 641, 642; F-T-054-36 | F-T-048-661 to 680 / 681 to 700 | `data/t048-last3-<who>-r2.json` |
| T-052 | old answers, finger, end of a sign-in (A7m, A7p1 to 3) | 401, 402, 406, 416, 421, 446, 451, 454, 455 (MAJOR), 403, 411, 456 to 458, 591, 601; F-T-048-606; F-T-055-106, 152, 154, 155 | F-T-052-496 to 515 / 516 to 535 | `data/t052-last3-<who>-r2.json` |
| T-054 | look (L5) | 91 (MAJOR), 92 to 95, 72 to 75 | F-T-054-106 to 120 / 121 to 135 | `data/t054-last3-<who>-r2.json` |
| T-055 | form, card, question (b9, b9b, b10) | 151 (MAJOR), 101 to 105, 116 to 118, 156 to 160. 153 (200 friends) and the contract (141 to 143, 96 to 99) come later | F-T-055-191 to 205 / 206 to 220 | `data/t055-last3-<who>-r2.json` |

Diff: `da1d7c6a..258e6b2f` (product about 900 lines in 24 files). Base for all four files `da1d7c6a`, head `258e6b2f`.

**Look hardest at**
1. The old reproductions first, at this head: `T-052/app-last-q/`, `T-055/app-last-p/`, `T-055/astra-a14/`, `T-054/astra-a15/`, `T-052/astra-a10/`, `T-048/astra-a11/`, `T-048/a7hij-opus-r1/` (README in each). A red row is judged by the promise, not by the label or the timing of the old probe.
2. Where two repairs meet: the guards of Back, Block, report form, sending and the question list one after another (is a real tap ever swallowed without a word, for longer than half a second, or twice); `sent` that hides the offers, a failed sending, a second visit; `pendingLanding` against tabs, covers, a second acceptance, a reading that fails, a friendship that ended; `liftMark` in `authController.ts` (a real suspension that is ignored is worse than a late one that is believed); the ordered loaders (`answered`, `epoch`, `silent`): a list that never says a failure, or stays loading for ever.
3. The first 401 and signing in again; deletion with an unknown end; an old screen that writes after a sign-out.
4. Block: never sent without the red button, never without effect and without a word; during a call at once.
5. **The older tests that were changed since `da1d7c6a`:** each one, line by line: wanted by a decision, or weakened? Above all `a7k2ClockAndWalk.test.ts` (565), `t033-s3f-one-report.test.ts`, `reportWords*.test.ts`, `openChatGone.test.ts`, `walk.test.ts`.
6. Planted faults of your own in the new product lines, each proven loaded.

**Rules:** your folder is in my message; `git switch --detach 258e6b2f`, `npm run build:shared` in `projects/yaarian`; leave files that lie there. Real React (D-529). Touched tests, probes, faults, typecheck; NO full run (the builder's: 272 suites, 3912 tests, green). No database, no container. One test run at a time, ONE worker.
Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/last3-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
Write each result file as soon as its part is judged, so that nothing is lost if your limit ends. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`; only ids of the file's own task; an old point of another task goes into your text. A BLOCKER or MAJOR needs a saved reproduction; what is only a wish or a wording is MINOR. No read-back: start, and finish with a verdict for each part, old points and new findings in one line each, your view on point 5, what you did not verify.
