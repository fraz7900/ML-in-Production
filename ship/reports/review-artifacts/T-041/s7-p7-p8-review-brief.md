# Review: T-041 S7 P7a, P7b, P8 (the first screens of practice calls), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call from a profile and waits; the other sees a card. The logic of both sides is reviewed. These slices draw it: reach and speech on today's screens (P7a), the layer with waiting screen and card (P7b, with P9b), asking from a profile and my own state (P8). The switch `PRACTICE_SCREENS_ENABLED` is off; **P7a changes screens that people see today**. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian": no random path, privacy); under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections **1.1 to 1.3**, 3 ("What lies on top of what"), **4**, 6.1 rows P7, P8, P9, **10** ("The first screens"); the briefs `s7-p7-brief.md`, `s7-p8-brief.md`; the texts `pr-t041-s7-p7a-body.md`, `-p7b-body.md`, `-p8-body.md` (claims to be checked); D-407, D-469, D-477, D-478 in `ship/decisions.md`; F-T-033-704, F-T-041-784.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`. Leave `scripts/zz-debug.test.ts` alone. P7b and P8 lie beside each other; their joining (P8b) comes later.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P7a today's screens | 84e4263d..59b6443f | F-T-041-2526 to 2533 | `data/t041-s7-p7a-opus-r1.json` |
| P7b layer, waiting, card in place | 59b6443f..87280c21 without the merged `8194c503` | F-T-041-2534 to 2547 | `data/t041-s7-p7b-opus-r1.json` |
| P8 asking, own state | 8194c503..afc2f279 | F-T-041-2548 to 2560 | `data/t041-s7-p8-opus-r1.json` |

**Look hardest at**
1. **P7a and today's app:** a friend's call, its ring, the Block box, the banners, sign-in, a chat with an open keyboard: anything that can no longer be reached or seen, or is spoken twice or not at all? Is anything drawn anew that loses typed text?
2. **P7b:** every phase of the asker's snapshot has the right screen, text and buttons; no way out without "Cancel" or "Close"; Android's back button; a friend's call above it, the card above it, both ends at once; the app below comes back as it was; the box for a failed block stays visible.
3. **The user's sentences** letter by letter; nothing tells the asker about the other person; no countdown.
4. **P8:** nothing goes out without a chosen language and sentence, or twice; the three states; no text and no request with the switch off, an unknown state, no shared language; no hint whether the other person can be reached; nothing like a list of people to ask.
5. **Reach:** screen reader order and names, choices as choices, 48 high, the largest type on a small phone, both platforms.
6. Do the tests hold what the texts promise? Faults of your own, own jest cache folder for each.

**Checks:** the tests of `SignedInApp`, the call screens, the slices, typecheck, lint. No full app run (clean at the heads).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p7-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p9a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switch were on. **An account limit is near: write each result file as soon as its slice is done, in the order P7b, P8, P7a.**
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 6, what you did not verify.
