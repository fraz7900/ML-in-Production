# Review: T-041 S7 P10a (microphone first, round 1) and P5a3 (no dead card, round 2), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". P10a asks for the microphone before a request or a yes goes out. P5a3 is the fix pass for P5a2: a card whose time ran out behind a text was shown without a read (F-T-041-2501). The switch `PRACTICE_SCREENS_ENABLED` is off. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections **1.4**, 1.2, 2.2, 4, 6.1 rows P5 and P10, 10; the briefs `s7-p10a-brief.md`, `s7-p5a3-brief.md`; the texts `pr-t041-s7-p10a-body.md`, `-p5a3-body.md` (claims to be checked); `data/reviews/t041-s7-p5a2-opus-r1.json`, `-p9c-opus-r1.json`; round 1's probes and random drivers `s7-p5a2-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach 1cb09e69`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P10a | afc2f279..cf308ab5 | F-T-041-2561 to 2574 | `data/t041-s7-p10a-opus-r1.json` |
| P5a3 (delta review) | cf308ab5..1cb09e69 | F-T-041-2575 to 2585 | `data/t041-s7-p5a3-opus-r2.json` |

In the second file also the status of 2491, 2501, 2502, 2503.

**Look at**
1. **P10a, ask:** denied, never asked, answered late or never, the app in the background, two taps, sign-out while the phone's question is up: nothing goes out that should not, and nothing is stuck.
2. **P10a, yes:** the request ends while the question is up; another card comes; a permission that comes late never sends a yes for the wrong or a dead request; the first second of a card.
3. **P10a, friends' calls** ask where they asked before; no switch is changed; no word about the other person in the new sentence.
4. **P5a3:** 2501 closed for every way in which a card is uncovered; round 1's driver with other seeds, with texts that stay open long; is a living request lost or hidden for good by the repair? Coming back from sleep (2503).
5. Did the fix weaken a test or break something else?
6. Do the tests hold what the texts promise? Faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**`, the card, the profile, typecheck, lint. No full app run (clean at this head, 2911).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p10a-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p5a2-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
