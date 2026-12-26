# Review: the last app slices before the joining, two fresh Opus reviewers (parts P and Q)

Yaarian is a friends-first calling app; its first outside test is invitation only, with friends and chat, without calls. Round 1 (Opus) and the second reviewer (Astra) failed several app slices; the slices below repair them (built by another model, Gemini). You wrote none of it. My message names your part. A builder joins all of it afterwards on `agent/T-051-app-last`; the joining gets its own short look later.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; in `ship/decisions.md` D-528, D-529, D-531, D-533, D-534, D-538, D-540; the brief of each slice and the finding files that it names in `data/reviews/`; the saved probes that it names under `ship/reports/review-artifacts/` (use them again, README there). The builders' texts are claims to be checked.

## Part P: the look's points, the bio form, the contract
| Slice | Diff | Brief | New ids | Result file |
|---|---|---|---|---|
| Contract T-055, last delta | 78f44b52..43390d9d (written by the orchestrator, CRITICAL `packages/shared/**`) | `tasks/T-055.md`; open point F-T-055-51 in `t055-0-opus-r2.json` | F-T-055-96 to 100 | `data/t055-0-opus-r3.json` |
| L4 | 5bc63404..45e9a5ed | `T-054/l4-brief.md` | F-T-054-71 to 85 | `data/t054-l4-opus-r1.json` |
| b7 | 45e9a5ed..3abecd70 (with the plain merge of the contract) | `T-055/b7-brief.md` | F-T-055-101 to 115 | `data/t055-b7-opus-r1.json` |
| b8 (tests only) | 3abecd70..da1d7c6a | point 7 and 8 of `T-055/b7-brief.md` | F-T-055-116 to 125 | `data/t055-b8-opus-r1.json` |

Texts: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/pr-t054-l4-body.md`, `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/pr-t055-b7-body.md` and `-b8-`.
Look hardest at: (1) can anybody send another hello or question than the one that stands above the filled button, or none at all; (2) does the form lose a word on any way out and back (Back, each tab, the phone's back button, a cover, a call, a return, a failed saving, two savings); (3) is what is sent exactly what was changed, and does an old bio that today's rules refuse block the rest of the profile; (4) F-T-052-446: an old answer against a person opened again; (5) contrast of every state in light and dark, twice the letter size, one stop for a screen reader on a tile; (6) the contract: words that ordinary people write in English, Urdu, Hindi and mixed, refused by mistake, and phone numbers or links that still pass; (7) does the walk notice a button without effect on EACH screen, and a state that is said wrongly.

## Part Q: Block asks once, the clock, old answers, the finger, the end of a sign-in
| Slice | Diff | Brief | New ids | Result file |
|---|---|---|---|---|
| A7k (CRITICAL in effect: safety) | 5bc63404..9c5c6210 | `T-048/a7k-brief.md` | F-T-048-626 to 640 | `data/t048-a7k-opus-r1.json` |
| A7k2 | 9c5c6210..78da5184 | points 4 to 6 of the same brief; F-T-048-617 in `t048-a7i-astra-r1.json` | F-T-048-641 to 655 | `data/t048-a7k2-opus-r1.json` |
| A7m | 45e9a5ed..3eaee613 | `T-052/a7m-brief.md` | F-T-052-454 to 475 | `data/t052-a7m-opus-r1.json` |

Texts: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/pr-t048-a7k-body.md` and `-a7k2-`, `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/pr-t052-a7m-body.md`.
Known and said by the builders: one fault of 566 (`App.tsx:213`) is not noticed by a test; 580 and 391 have no tests yet; A7m's faults were not planted one by one (plant them); Block on the screen of an ENDED call is one tap (put off until before calls); the Block question and the report form still judge by `onPressIn` and move to A7m's finger rule in the joining. Do not report these again; say if one is worse than told.
Look hardest at: (1) Block: is it ever sent without the red button, never sent although it was pressed, sent about another person, or without a word when it failed; double tap, a second finger, slide off and back, a screen reader's activation, the phone's back button, a cover or a return in between; (2) the report: no message twice, no lost words, the thanks only for the form that sent; (3) the clock set back and forward, a long sleep, "suspended" that arrives late, a lift; no storm of connections and no wait longer than told; (4) old answers: EVERY read of the table and any read that is missing in it, answers in every order with failures between, an event in the middle; a newer reading that FAILS never throws away an older good answer, and an older one never overwrites a newer; (5) the finger helper with the real `Pressable`; (6) the first 401 of any request: nothing goes out afterwards but what the person taps, also during a deletion; signing in again works at once and nothing of the former session touches the new one.

## Both parts
**Your folder** is in my message: `git switch --detach <head>` for each slice, `npm run build:shared` in `projects/yaarian` each time. Untracked files that lie there belong to somebody else: leave them, and leave them out of what you judge.
Faults of your own, each proven to be loaded; real React (D-529), not the stand-in, where an effect or a touch matters.
**Checks:** the tests of the changed places, typecheck, lint of the changed files. NO full run (the builders did it: 3818 to 3823 passed). ONE test run at a time with ONE worker: the computer is short of memory and three others work. No database, no container.
**Commands:** short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool). A dcg block is reported (code and command) and not walked around. Scratch only in `data/app-last-p/` or `data/app-last-q/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file stays changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction (rubric in `docs/review-protocol.md`). Result files as the earlier ones in `data/reviews/`: `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Only ids of the file's own task. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, and what you did not verify.
