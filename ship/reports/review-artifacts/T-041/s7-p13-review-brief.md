# Review: T-041 S7 P13a, P13b, P13c and the last joining (the end of practice calls in the app), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call from a profile; the other sees a card. Everything is built; these are the last fix passes: P13a (the asker; F-T-041-2606 MAJOR: the limit for a busy phone ended an accepted call), P13b (P10d's F-T-041-2706 MAJOR, round 2, and small points of the asked side, the screens and the switch), P13c (tests), and their joining. Every switch is off. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t041-s7-p4d-opus-r2.json`, `-p4e-opus-r2.json`, `-p7c-opus-r2.json`, `-p6d-opus-r1.json`, `-p8c-opus-r1.json`, `-p10d-opus-r1.json`, `-p12-opus-r1.json`, `-p10c-opus-r2.json`; under `ship/reports/review-artifacts/T-041/`: the briefs `s7-p13a-brief.md`, `s7-p13b-brief.md`; the texts `pr-t041-s7-p13a-body.md`, `-p13b-body.md`, `-p13c-body.md`, `pr-t041-practice-trunk-3-body.md` (claims to be checked); the plan `t041-s7-screens-design.md` sections 2, 3, 10; the probes and simulation of earlier rounds: `s7-r2-opus/`, `s7-p10d-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`: `git switch --detach 650adb59`, `npm run build:shared` in `projects/yaarian`. Files of others stay (also `projects/yaarian/data/t041-s7-p3-opus-r2`).

| Part | Diff | New finding ids | Result file |
|---|---|---|---|
| P13a | 91894509..ed7813dc | F-T-041-2721 to 2735 | `data/t041-s7-p13a-opus-r1.json` |
| P13b | 91894509..604addb8 | F-T-041-2736 to 2750 | `data/t041-s7-p13b-opus-r1.json` |
| P13c and the joining `650adb59` | 604addb8..3db8cf39, and the merge | F-T-041-2751 to 2760 | `data/t041-s7-p13c-opus-r1.json` |

Status of the old points: in P13a's file 2606 to 2610, 2619, 2632, 2681 to 2683, 2691; in P13b's 2706, 2707, 2633, 2651 to 2653, 2657 to 2659; in P13c's 2631, 2654, 2660, 2708. Write each file as soon as its part is done, in this order.

**Look at**
1. **2606:** the table of limits and timers in P13a's text: complete and true? Drive the earlier simulation with a friend's ring, a slow and a rough network, other seeds, against the joined head: an accepted request lost with a good network, a second "End", an "End" for another call, a stuck phase?
2. **2607:** up to three reads of one call at once: can a late answer do harm? **2632:** the ending after a ring: right in every order?
3. **2706:** nothing that moves can put another action under a finger; the first second counts for "Report or block" too.
4. **The switch "practice requests":** true after a failure, no answer, another device's change, coming to the front, opening Settings.
5. Tests changed on purpose are named in the texts: right, nothing weakened? Does the joined head hold what each part promised?
6. A few faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**`, `calls/**`, the screens, typecheck, lint. No full app run and no `test:e2e` (both clean at this head).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p13-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
**Result files** as `data/reviews/t041-s7-p4d-opus-r2.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on.
Do not stop for a read-back: start, and finish with a verdict for each part, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
