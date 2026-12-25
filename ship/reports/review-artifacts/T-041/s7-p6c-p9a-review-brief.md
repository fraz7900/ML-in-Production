# Review: T-041 S7 P6c, P7t, P9a (open points, all texts, the card), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". The runtimes of both sides exist and are reviewed. P6c closes their small points, P7t puts every sentence into one file, P9a is the card. The switch `PRACTICE_SCREENS_ENABLED` is off and nothing draws the card yet. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 1.1 to 1.3, 3, **4 whole**, 6.1 rows P6, P7, P9, **10**; the briefs `s7-p6c-brief.md`, `s7-p9a-brief.md`; the texts `pr-t041-s7-p6c-body.md`, `-p7t-body.md`, `-p9a-body.md` (claims to be checked); `data/reviews/t041-s7-p6{a0,a1,a2,b1,b2,b3a,b3b}-opus-r1.json`; D-407, D-469, D-477, D-478 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach a4797c88`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P6c open points | e99b8268..429e3a63 | F-T-041-2461 to 2470 | `data/t041-s7-p6c-opus-r1.json` |
| P7t texts | 429e3a63..fecedcaa | F-T-041-2471 to 2478 | `data/t041-s7-p7t-opus-r1.json` |
| P9a card | fecedcaa..a4797c88 | F-T-041-2479 to 2490 | `data/t041-s7-p9a-opus-r1.json` |

In the first file also the status of 2381, 2386, 2394, 2395, 2403, 2408, 2409, 2415, 2421.

**Look at**
1. **P6c, 2403 changes code that runs today** (the call controller's listeners): does anything in a friend's call hide a fault now that was seen before, or change its order? Is swallowing the error without a word right?
2. P6c: each old point closed without breaking another; 2415 with random orders if cheap.
3. **P7t:** every sentence of the plan there, word for word; the user's three exactly; nothing in the app that still writes one elsewhere; no text that tells the asker something about the other person, or the other way round; what `errorText.ts` said before for friends' things is unchanged; names with strange signs or very long ones.
4. **P9a:** a tap counts only for the request that is drawn, never in the first second, never after a change under the finger; 60 % of the height, largest type, both platforms; one card at a time; what a screen reader hears and can reach; "Close" and "Connecting" end where they should. The builder's five choices are in its text: right?
5. Do the tests hold what the texts promise? Faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**`, `calls/**`, the card, the texts, typecheck, lint. No full app run (clean at this head, 2813).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p9a-opus-r1/` at the ROOT of your folder; leave it there, I copy it first (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p6a2-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switch were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 5, what you did not verify.
