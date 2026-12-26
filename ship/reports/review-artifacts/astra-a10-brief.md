# Astra review A10 (app): the repairs after your groups A6d and A7b, and our own walk

Read `astra-common.md` beside this file first, with one change: try things at **`33f847da`** (`git switch --detach 33f847da`, `npm run build:shared` in `projects/yaarian`): it holds all slices below. Scratch: `data/astra-a10/`. App only: no database, no probes that kill connections or processes (D-518).

You are a fresh reviewer. Earlier Astra reviewers failed app slices on seven MAJOR and one BLOCKER; these nine slices repair them. Fresh Opus reviewers judged each; A7b1 failed there on a crash (F-T-052-286) that A7d repairs. Judge each slice at its own head, with "repaired in ..." where a later one of them repairs it.

| Slice | Diff | Old ids | New ids | Result file |
|---|---|---|---|---|
| T-052 A7b1 | f6128ce2..70df9162 | F-T-052-252 (BLOCKER), 286 | F-T-052-401 to 405 | `data/t052-a7b1-astra-r1.json` |
| T-052 A7b2 | 39b4afe8..b8a857b1 | F-T-052-251, 253, 261 (MAJOR), 262, 263, 266, 271 (MAJOR), 272, 273, 281 | F-T-052-406 to 410 | `data/t052-a7b2-astra-r1.json` |
| T-052 A7c | b8a857b1..eea56886 | F-T-048-466, 476 to 478 | F-T-052-411 to 415 | `data/t052-a7c-astra-r1.json` |
| T-048 A7d | eea56886..ff150c47 | F-T-048-487 (MAJOR), 491 (MAJOR), 486, 492, 493; F-T-051-359 (MAJOR), 360 (MAJOR), 385 | F-T-048-591 to 600 | `data/t048-a7d-astra-r1.json` |
| T-052 A7f | ff150c47..e21d2484 | F-T-052-287, 288, 290 | F-T-052-416 to 420 | `data/t052-a7f-astra-r1.json` |
| T-052 A7f2 | e21d2484..39e70e17 | F-T-052-289, 302, 303 | F-T-052-421 to 425 | `data/t052-a7f2-astra-r1.json` |
| T-048 A7e (tests) | ff150c47..15253178 | D-529 | F-T-048-601 to 605 | `data/t048-a7e-astra-r1.json` |
| T-048 A7g | 39e70e17..b0a69987 | F-T-048-507 to 509 | F-T-048-606 to 612 | `data/t048-a7g-astra-r1.json` |
| T-048 A7g2 | b0a69987..33f847da | F-T-048-506, 510 | F-T-048-613 to 615 | `data/t048-a7g2-astra-r1.json` |

**Read:** D-522, D-524, D-528, D-529, D-533 in `ship/decisions.md`; the briefs `T-052/a7b-fix-brief.md`, `a7c-brief.md`, `a7f-brief.md`, `T-048/a7d-brief.md`, `a7e-brief.md`, `a7g-brief.md`; your colleagues' results `data/reviews/t052-e9b1-astra-r1.json`, `t052-e9c-`, `t052-e9d-`, `t048-a6a1-astra-r2.json`, `t048-a6a2-astra-r2.json`, `t051-a7-astra-r2.json` with the probes `T-048/astra-a6d/`, `T-052/astra-a7b/`; the Opus results of the same slices (`data/reviews/t052-a7b1-opus-r1.json` and so on) and their probes `T-048/a7g-opus-r1/`, `T-048/a7cd-opus-r1/`.
**Known and repaired after these heads (A7h, A7i, A7j, reviewed separately now): do not report again:** F-T-052-336 to 340, 346; F-T-048-492 (came back), 526 to 528, 536 to 540; the two seconds before missed messages appear after a return; the wait of 5 to 7 minutes after a lost first question; "Report message" that shows nothing.

**Questions**
1. The one rule for the check (A7d, A7g): is there a history of events in which a suspended person, awake and connected to the network, does not learn it within the time that the rule promises, or in which an active person is shut out for longer than until the next answer?
2. After a sign-out, a suspension or a deletion: what of the old life can still speak, send, or come back?
3. The person is gone (A7b1): what of them is still on the screen, in the memory or in a hint, and can the one who stays conclude which of deletion, block or suspension it was?
4. The guards in elapsed time: a phone that sleeps, a clock that is set, a person with a screen reader or a switch: who is shut out from a button that they need?
5. The walk with the real React: which mistake would still blank the app for a tester and leave all our tests green?

Nine slices are many: take the ones with a MAJOR or BLOCKER first (A7d, A7b1, A7b2, A7g), write each file as soon as its slice is done. If your 5-hour window comes near its end, stop after the slice you are in and say which are left. Points of another task than the file's go into its summary with their status, not into its list.
