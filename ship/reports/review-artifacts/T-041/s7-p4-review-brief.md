# Review: T-041 S7 P4a, P4a2, P4b, P4c (the asker's runtime in the app), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call. The asker's thinking part (a pure machine) and the joining exist and are reviewed. These slices connect them with the server, the timers and the app's life. No screen; the switch `PRACTICE_SCREENS_ENABLED` is off, and then nothing may even be created. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 1.1, 2.1, **3**, 6.1 rows P4, **10 whole**; the brief `s7-p4-brief.md`; the texts `pr-t041-s7-p4a-body.md`, `-p4a2-body.md`, `-p4b-body.md`, `-p4c-body.md` (claims to be checked); D-302, D-444, D-478. In the code: the list for P4 in the head of `practice/askMachine.ts`, `calls/CallController.ts`, `calls/callRuntime.ts`, `events/`, `session/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`: `git switch --detach 84e4263d`, `npm run build:shared` in `projects/yaarian`. Files of others stay.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P4a requests, reads, timers, door | 8e2bec68..e53e4516 | F-T-041-2346 to 2354 | `data/t041-s7-p4a-opus-r1.json` |
| P4a2 leaving, "End", sign-out | e53e4516..13da0319 | F-T-041-2355 to 2362 | `data/t041-s7-p4a2-opus-r1.json` |
| P4b joining | 13da0319..b5d4c115 | F-T-041-2363 to 2371 | `data/t041-s7-p4b-opus-r1.json` |
| P4c factory, switch, wiring (without its merge of c5b50ff5, reviewed by somebody else at the moment) | b5d4c115..84e4263d | F-T-041-2372 to 2380 | `data/t041-s7-p4c-opus-r1.json` |

**Look hardest at**
1. **Every point of the list for P4** in the head of `askMachine.ts`, one by one: exactly one answer for each effect that wants one, never two; timers replaced and dropped rightly; one clock that never goes back.
2. **A yes is not lost:** both events lost; the app comes back to the front; the network returns; the call must be joined within the 30 s of D-302. Let the real runtime run against a stand-in server with many random orders, if you can do it cheaply.
3. **"End" once, by one side only**, for leaving, take-back, a failed read, a busy phone, sign-out; never for another call.
4. **Sign-out in every phase:** 5 s at most, nothing of the old session goes out or comes in afterwards, the next account on this phone hears nothing.
5. **The switch off:** no runtime, request, timer, listener. Switched on: does anything change for friends' calls (ring, accept, end, the slot)?
6. **Privacy:** no id, name, key or reply in a log or error; no profile or friends read at any end; the name is gone after the end and after sign-out.
7. **The door for the screens:** can P7 and P8 be built from the snapshot without knowing the inside? What is missing?
8. **Do the tests hold what the texts promise?** Faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**` and `calls/**`, `SignedInApp`'s, typecheck, lint. No full app run (clean at this head).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load on the computer. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p4-opus-r1/` at the ROOT of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p3b-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switch were on.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 8, what you did not verify.
