# Review: T-041 S7 P10d (open points of the microphone question and of the cards), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". Before a request or a yes goes out, the app asks for the microphone. P10d closes five small points of the last review. All switches are off. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t041-s7-p10a-opus-r1.json`, `-p5a3-opus-r2.json`; under `ship/reports/review-artifacts/T-041/`: the brief `s7-p10d-brief.md`, the text `pr-t041-s7-p10d-body.md` (claims to be checked), the plan `t041-s7-screens-design.md` sections 1.4, 2.2, 10; the driver and probes `s7-p10a-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach 1495165e`, `npm run build:shared` in `projects/yaarian`. **Diff:** `05c11521..1495165e` (about 300 lines). **New findings:** F-T-041-2706 to 2720, result `data/t041-s7-p10d-opus-r1.json`, with the status of 2561 to 2563, 2575, 2576.

**Look at**
1. **2561:** after a question that never got an answer the next tap asks anew. The builder names a limit: if the app counts as being in front while the phone's own question is still up, a waiting tap gets "no" after 2 s. How does React Native's `AppState` behave on Android and iOS while a permission question is shown (read the source and say so)? Can an ordinary first question run into this: the person thinks for ten seconds, taps "Allow", and nothing goes out?
2. **2575:** the other cards are read after a yes that led to no call; is a living request hidden for good, is something read too often, does it fit the rules of the card (first second, never replaced under a finger)?
3. **The seeds:** the builder says that 500214 and 601231 are a lost last event (allowed: the read comes 2 s after the length) and that 700658 was 2575. True? Some new seeds of your own.
4. Two existing tests were changed, and the driver's check "two questions at once" became a note: right, or weakened?
5. Do the tests hold what the text promises? A few faults of your own, own jest cache folder for each.

**Checks:** the tests of `practice/**`, the card, the profile, typecheck, lint. No full app run (clean at this head, 3080).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p10d-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in the result file.
**Result file** as `data/reviews/t041-s7-p10a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on. An account limit may be near: write the file early and add to it.
Do not stop for a read-back: start, and finish with the verdict, the status of the old points, new findings in one line each, your answers to 1 to 5, what you did not verify. Keep it short.
