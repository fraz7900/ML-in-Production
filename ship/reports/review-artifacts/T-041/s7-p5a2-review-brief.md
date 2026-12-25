# Review: T-041 S7 P9c and P5a2 (open points of the card; the card is read again), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". P9c closes the small points of the card, the texts and P6c; P5a2 is the last missing piece of that side: a card whose time is over is read again, and nobody is shown a dead one. The switch `PRACTICE_SCREENS_ENABLED` is off and nothing draws the card yet. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 1.2, **2.2**, 3 ("Meeting"), 6.1 rows P5, P6, P9, **10**; the briefs `s7-p9c-brief.md`, `s7-p5a2-brief.md`; the texts `pr-t041-s7-p9c-body.md`, `-p5a2-body.md` (claims to be checked); `data/reviews/t041-s7-p6c-opus-r1.json`, `-p7t-`, `-p9a-`; D-478, D-482 in `ship/decisions.md`. Probes and random drivers of earlier reviewers: `s7-p9a-opus-r1/`, `s7-p6-2-opus-r1/`, `s7-p6-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach 8194c503`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P9c open points | a4797c88..7b46196b | F-T-041-2491 to 2500 | `data/t041-s7-p9c-opus-r1.json` |
| P5a2 the card is read again | 7b46196b..8194c503 | F-T-041-2501 to 2515 | `data/t041-s7-p5a2-opus-r1.json` |

In the first file also the status of 2461 to 2463, 2471, 2472, 2479 to 2482.

**Look at**
1. **2479, 2481:** can anything still move the two answers under a finger, or let a press answer another card (a late name, "1 more request", large type, a card that comes back after a call)?
2. **P5a2, no dead card:** hidden by a call, a ring or a yes; its length over when it comes to the front; both events lost; no network; the read never answers or fails. Is something ever shown that the server has already closed, and is a living request ever lost for good?
   Decided: a card that was given up and that a new list brings back is shown on the list's word and read 2 s later.
3. The reads: only the card on the screen, at most six, never two at a time, nothing left over after the end, a block, sign-out.
4. "Not now": three tries, also at `online`, and never for another request.
5. The runtime (P6) with it: random orders of the two sides once more, if cheap (the drivers are there); friends' calls untouched; with the switch off nothing is created.
6. Do the tests hold what the texts promise? Faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**` and the card, typecheck, lint. No full app run (clean at this head, 2855).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p5a2-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p9a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switch were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
