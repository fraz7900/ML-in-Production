# Review round 2: T-041 S7 P5, the fixes (the machine of the person who is asked), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". The thinking part of that app is one pure function. Round 1: P5a1 PASS, P5b1 FAIL (F-T-041-2211), P5b2 PASS. You look at the fix commits against the findings of round 1 (`docs/review-protocol.md`, delta review). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t041-s7-p5a1-opus-r1.json`, `-p5b1-`, `-p5b2-`; the fix brief `ship/reports/review-artifacts/T-041/s7-p5-fix1-brief.md`; the plan `t041-s7-screens-design.md` there: sections 2.2, 10; the texts `pr-t041-s7-p5c-body.md`, `-p5d-body.md` (claims to be checked); round 1's driver, probes and faults in `s7-p5-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra`: `git switch --detach 97c179c4`, `npm run build:shared` in `projects/yaarian`. Files of others stay.

| Slice | Diff | Result file |
|---|---|---|
| P5c behaviour | 974afbcd..a2caa098 | `data/t041-s7-p5c-opus-r2.json` |
| P5d fault tests, list for P6 | a2caa098..0d6a029b | `data/t041-s7-p5d-opus-r2.json` |
| P5d2 random runs | 0d6a029b..97c179c4 | `data/t041-s7-p5d2-opus-r2.json` |

New findings: F-T-041-2296 to 2315. In the first file also the status (fixed, not-fixed, regressed) of 2201 to 2203, 2211 to 2214, 2221 to 2223.

**Look at**
1. Is 2211 really closed: one deadline, always an end, for every way in which a join can fail or never answer; "End" exactly where the rules say (none after `over`)? Run round 1's driver against the new head, with other seeds than those in the test.
2. Did a fix break something else? Rules that changed on purpose are listed in P5c's text: right, and no existing test weakened beyond them?
3. Are the names and meanings of the joining words the same as `joinPractice` gives (`git show 7abd6c25:projects/yaarian/apps/mobile/src/calls/CallController.ts`; a limit of 20 s for the whole join is being added)?
4. The builder's own notes: an unblocked person's cards come back only after an app restart; two faults named and not tested. Acceptable?
5. The list for P6: could you build the runtime from it?
6. The random test: does it hold its promises (plant round 1's faults), is it steady and quick?

**Checks:** the machine's tests, typecheck, lint. No full app run (clean at this head).
**Commands:** short plain ones; read with your read tool, not `sed`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p5-opus-r2/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p5b1-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the machine were in use.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of each old finding, new findings in one line each, your answers to 1 to 6, what you did not verify.
