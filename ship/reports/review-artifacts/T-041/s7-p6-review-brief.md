# Review: T-041 S7 P6 (the runtime of the person who is asked, and where both sides meet), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes" and "Not now". The thinking part (a pure machine, P5) and the joining (P2) are reviewed. These slices connect them with the server, the timers and the app's life, beside the asker's runtime (P4, its review is on its way). No screen; the switch `PRACTICE_SCREENS_ENABLED` is off, and then nothing may even be created. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 1.2, 1.3, 2.2, **3**, 6.1 rows P6, **10 whole**; the brief `s7-p6-brief.md`; the texts `pr-t041-s7-p6a0-body.md` to `-p6b3-body.md` of your part (claims to be checked); `data/reviews/t041-s7-p5e-opus-r1.json` (2336, 2337); D-302, D-444, D-478. In the code: the list for P6 in the head of `practice/answerMachine.ts`, the asker's `PracticeRuntime.ts`, `askJoiner.ts`, `practiceScope.ts`, `calls/CallController.ts`.

**Your folder** and part are in my message. `git switch --detach e99b8268`, `npm run build:shared` in `projects/yaarian`. Files of others stay.

| Part | Slice | Diff | Finding ids | Result file |
|---|---|---|---|---|
| 1 | P6a0 shared parts moved | 34c5e892..440e7041 | F-T-041-2381 to 2385 | `data/t041-s7-p6a0-opus-r1.json` |
| 1 | P6a1 requests, reads, timers, door | 440e7041..fc0c5bf7 | F-T-041-2386 to 2393 | `data/t041-s7-p6a1-opus-r1.json` |
| 1 | P6a2 accept, join, take back, sign-out | fc0c5bf7..87b08d9f | F-T-041-2394 to 2402 | `data/t041-s7-p6a2-opus-r1.json` |
| 1 | P6b1 a block | 87b08d9f..24e25e02 | F-T-041-2403 to 2407 | `data/t041-s7-p6b1-opus-r1.json` |
| 2 | P6b2 own state, the asker's name | 24e25e02..8a84d012 | F-T-041-2408 to 2414 | `data/t041-s7-p6b2-opus-r1.json` |
| 2 | P6b3a first half of the wiring | 8a84d012..537d7f9e | F-T-041-2415 to 2420 | `data/t041-s7-p6b3a-opus-r1.json` |
| 2 | P6b3b wiring and meetings | 537d7f9e..e99b8268 | F-T-041-2421 to 2430 | `data/t041-s7-p6b3b-opus-r1.json` |

**Known, not findings:** the fresh read of a card after its length is over, and of a request that was hidden by a call (P5a2, waits for an answer of the user).

**Part 1, look hardest at**
1. P6a0 moves code out of P4's runtime: does the asker's side behave exactly as before?
2. Every point of the list for P6: one answer for each effect that wants one, never two; the accept breaks off after 10 s and a late answer still counts for the clean-up; timers dropped rightly.
3. A yes only by a finger on this card; joined once; "End" once, by one side, only for a call that this session accepted and never joined; the microphone quiet afterwards.
4. Sign-out in every phase: 5 s at most, then silence; the next account hears nothing.
5. A block: three outcomes through `subscribeBlocks`; today's callers and texts unchanged; no card for somebody who is really blocked.

**Part 2, look hardest at**
1. **Each row of the table "Meeting"** (plan, section 3): forced, both ways round. Can both sides hold the one call slot against each other so that neither joins? The builder chose: a yes that is out keeps the slot.
2. Own state: read when it should be, kept, never wrong for the next account; the two refusal words.
3. The name: at most one read when the card comes, 1.5 s, "Someone"; no profile or friends read at any end; gone after the end and after sign-out.
4. The switch off: nothing created. On: friends' calls the same (ring, accept, end, slot)?
5. The two runtimes together against a stand-in server with random orders, if you can do it cheaply.

**Both parts:** privacy (no id, name, key or reply in a log or error); do the tests hold what the texts promise (faults of your own, own jest cache folder for each)?

**Checks:** the tests of `practice/**`, `calls/**`, `SignedInApp`'s, typecheck, lint. No full app run (clean at this head, 2756).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p6-opus-r1/` at the ROOT of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p3b-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switch were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers, what you did not verify.
