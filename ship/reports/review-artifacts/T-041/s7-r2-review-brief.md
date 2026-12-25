# Review round 2: T-041 S7 P4d, P4e (the asker's fixes), P7c (the screens' fixes); round 1: P6d, P8c. Fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call from a profile; the other sees a card. Round 1 gave two FAILs: P4a2 (F-T-041-2355, an old timer ends the next call) and P7b (F-T-041-2534, on Android a screen reader hears nothing on the asked side). P4d, P4e and P7c are the fix passes (delta review, `docs/review-protocol.md`). P6d and P8c are new small slices. All switches are off. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); `data/reviews/t041-s7-p4a-opus-r1.json`, `-p4a2-`, `-p4b-`, `-p4c-`, `-p3f-`, `-p6b3a-`, `-p7a-`, `-p7b-`, `-p8-`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 2.1, 3, 4, 10; the briefs `s7-p4-fix1-brief.md`, `s7-p7-fix1-brief.md`, `s7-p8c-brief.md`; the texts `pr-t041-s7-p4d-body.md`, `-p4e-`, `-p7c-`, `-p6d-`, `-p8c-` (claims to be checked); round 1's probes in `s7-p4-opus-r1/`, `s7-p7-opus-r1/`. The setting's rules: the comments in `packages/shared/src/talk.ts` at `45b495f5`.

**Your folder** is in my message: `git switch --detach <head>` for each, `npm run build:shared` in `projects/yaarian`. Files of others stay.

| Slice | Diff | New finding ids | Result file |
|---|---|---|---|
| P4d | 19cb7a07..a42e7df7 | F-T-041-2606 to 2618 | `data/t041-s7-p4d-opus-r2.json` |
| P4e | a42e7df7..ba3b82bb | F-T-041-2619 to 2630 | `data/t041-s7-p4e-opus-r2.json` |
| P7c | 6edba0a5..494108ec | F-T-041-2631 to 2650 | `data/t041-s7-p7c-opus-r2.json` |
| P6d | 1cb09e69..f185764e | F-T-041-2651 to 2656 | `data/t041-s7-p6d-opus-r1.json` |
| P8c | f185764e..45b495f5 without the merged `10c9219c` | F-T-041-2657 to 2670 | `data/t041-s7-p8c-opus-r1.json` |

Status of the old points: in P4d's file 2326 to 2328, 2346, 2347, 2355, 2356, 2363 to 2368, 2372, 2416; in P7c's 2526, 2527, 2534 to 2536, 2548 to 2550; in P6d's 2417.

**Look at**
1. **2355:** closed for every timer or wait that can outlive its request? Round 1's simulation with other seeds against the new head: no accepted request lost with a good network.
2. Did a fix break something else: "Close" that is not "Cancel", the list before "not sent", sign-out within 5 s, the one "End"?
3. **2534:** Android and iOS each say every thing once, also the same words for another request, nothing under a friend's call; friends' calls spoken as before.
4. **P6d:** a put-away card comes back only by my own ask that met it, never by another list, never after a block.
5. **P8c:** the switch shows the truth after a failure, no answer, two quick taps, another device's change, sign-out; nothing without the big switch or with an older server; the merge of the server part lost nothing in the app.
6. Do the tests hold it? A few faults of your own, own jest cache folder for each.

**Checks:** the slices' tests and their neighbours, typecheck, lint. No full app run (clean at the heads).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-r2-opus/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p5a2-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on. Write each result file as soon as its slice is done (an account limit may be near), in the order P4d, P7c, P8c, P6d, P4e.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
