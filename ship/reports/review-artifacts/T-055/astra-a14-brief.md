# Astra A14 and A15: the bio with its shared rules, and the new look of the profile

Two fresh reviewers; my message names your part. You wrote none of it. Yaarian is a friends-first calling app; its first outside test is by invitation (Android). Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. Read `docs/review-protocol.md`, `docs/threat-model.md`, D-529, D-531, D-534, D-536, D-538 in `ship/decisions.md`.

## A14: T-055, contract and app
| Judge | Range | Read | New ids | Result |
|---|---|---|---|---|
| The contract (CRITICAL `packages/shared/**`, written by the orchestrator) | 0d21de63..43390d9d | `tasks/T-055.md`, `data/reviews/t055-0-opus-r1.json` to `-r3.json` | F-T-055-141 to 150 | `data/t055-0-astra-r1.json` |
| The app: form, card, question (b3 to b8) | the T-055 commits in 33f847da..da1d7c6a; judge the state at `da1d7c6a` | `T-055/b3-brief.md`, `b5-brief.md`, `b7-brief.md`; the results b3 to b8 | F-T-055-151 to 170 | `data/t055-app-astra-r1.json` (base 45e9a5ed) |

Known, do not report again: F-T-055-96 to 99, 101 to 106, 116 to 118.
Look hardest at: (1) the contract: time of the expressions on hostile text (160 signs, 320 units, piles of marks), a bio that the app lets through and the server refuses or the other way round, on Hermes as on Node; an old app or an old server beside the new fields; unknown keys; (2) the form: a lost word, a word saved that nobody typed, two savings, a late answer from an earlier visit, null against a missing key; (3) the card and the question: which words go out, twice or not at all; what the other person sees after acceptance; (4) text of others on the screen: direction signs, long words, line breaks, what a screen reader hears; (5) the walk: a dead button that nobody notices.
Scratch `data/astra-a14/`.

## A15: T-054, the look of the profile and the lists (L3, L3b, L4)
| Range | Read | New ids | Result |
|---|---|---|---|
| the T-054 commits L3 and L3b before 5bc63404, and 5bc63404..45e9a5ed; judge the state at `45e9a5ed` | `T-054/l3-brief.md`, `l3b-brief.md`, `l4-brief.md`; `data/reviews/t054-l3-opus-r1.json`, `t054-l4-opus-r1.json`; probes `T-054/opus-r1/`, `T-055/app-last-p/` | F-T-054-91 to 105 | `data/t054-l3l4-astra-r1.json` (base 5bc63404) |

Known: F-T-054-71 to 75; F-T-054-36 (Block) belongs to T-048.
Look hardest at: (1) can another hello or question go out than the one above the button; (2) a tile that opens the wrong person when the list changes under the finger; (3) every state in light and dark, twice the letter size, 320 points wide: hidden, cut or unreadable; (4) one stop, one role, one name for a screen reader; what changes is said; (5) back, tabs and covers with an open list of words.
Scratch `data/astra-a15/`.

## Both
Your folder is in my message: `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`. Leave files that lie there. Real React (D-529), not the stand-in, where an effect or a touch matters. Only touched tests, probes and faults of your own, each proven loaded; NO full run, no database, no container. One test run at a time, ONE worker: the computer is short of memory. Put several checks into one script where you can.
Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Leave your scratch until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction; `line` one number, `decision` null, status `open`, `fixed`, `regressed`. No read-back: start, and finish with a verdict for each file, findings in one line each, answers, what you did not verify.
