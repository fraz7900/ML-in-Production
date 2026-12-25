# Review: T-041 S7 P8b, P11, P10b (parts joined; the time of a call; report and block from the card), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call from a profile and waits; the other sees a card. These slices join the parts (P8b), show the time of a practice call (P11), and make "Report or block" on the card work (P10b). `PRACTICE_SCREENS_ENABLED` is off. The slices under them (P7a, P7b, P8, P10a, P5a3) are being reviewed by others at the moment. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian": report and block, privacy), `docs/threat-model.md`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 1.1, 1.2, 2.2 rule 6, 3, **4**, 6.1 rows P10 and P11, 9 (first point), 10; the briefs `s7-p11-brief.md`, `s7-p10b-brief.md`; the texts `pr-t041-s7-p8b-body.md`, `-p11-body.md`, `-p10b-body.md` (claims to be checked); D-407, D-444, D-478 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`: `git switch --detach 6edba0a5`, `npm run build:shared` in `projects/yaarian`. Files of others stay (also `projects/yaarian/data/t041-s7-p3-opus-r2`).

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P8b joined | 87280c21..19cb7a07 without the merged `afc2f279` | F-T-041-2586 to 2589 | `data/t041-s7-p8b-opus-r1.json` |
| P11 time | 19cb7a07..f1bfa0c6 | F-T-041-2590 to 2597 | `data/t041-s7-p11-opus-r1.json` |
| P10b report, block | f1bfa0c6..6edba0a5 without the merged `cf308ab5` and `1cb09e69` | F-T-041-2598 to 2605 | `data/t041-s7-p10b-opus-r1.json` |

**Look hardest at**
1. **P10b, a block works:** from the tap on, the card is gone, the request ends, no yes and no join of this person can follow; the block really goes out, also when the request ends meanwhile, a friend rings, the app goes to the back, the session ends; a refused one is said; a report is never lost. Nothing tells the asker of a block or a report.
2. **Under the panel** nothing can be hit or is announced; what comes back afterwards is right and not dead.
3. **P11:** the minutes come from the server's times; "two minutes" once and never too early; which end sentence comes when; nothing of it in a friend's call; no claim about the other person ("time is over" for a hang-up in the last minute is accepted).
4. **P8b:** from the tap on a profile to the waiting screen through the real wiring; the switch off means nothing at all; the props say no more than needed.
5. **Today's app:** `SignedInApp`, `Underneath`, `CallLayer`, `CallOverlay`, the safety panels: is anything different for people without practice screens?
6. Reach: screen reader, back button, 48 high, largest type.
7. Do the tests hold what the texts promise? Faults of your own, own jest cache folder for each.

**Checks:** the slices' tests, `SignedInApp`'s, the call screens, safety, typecheck, lint. No full app run (clean at this head, 2970).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p10b-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p9a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 7, what you did not verify.
