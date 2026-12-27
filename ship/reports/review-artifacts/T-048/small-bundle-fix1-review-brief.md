# Round 2 of the small bundle (T-048, T-051): delta review. Fresh Astra = S, fresh Opus = O. VERY SMALL

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Delta, and only this:** `26d5bd38b36b27bdf8a36335ef9c425fed4c85c5` to the head named in the "go", branch `agent/T-048-small-bundle`. Files: `apps/mobile/src/viewmodel/safetyOutbox.ts`, `apps/mobile/__tests__/safetyOutboxClose.test.ts`, `services/backend/src/upgrade.test.ts`, under `projects/yaarian/`.
- **Whole bundle** (what the pull request will hold): from main `5a1fabf75b5d845ea9a1a1b6960d7d2ac83edb24`. Compare with main wherever the question is "was it better before?".
- Brief of the fix: `small-bundle-fix1-brief.md` beside this file; the builder's evidence: `small-bundle2-build/` (claims, not evidence). Round 1: Astra FAIL (T-048.81, T-051.87; `small-bundle-s/`, `data/reviews/t048-smallb-astra.json`), Opus PASS (T-048.80; `small-bundle-o/`, `data/reviews/t048-smallb-opus.json`), both in the main checkout `/home/fraz79/projects/paseo-trial-repo/`.

## What must be true

1. **861 (= 870):** the same drawn "Send report", pressed twice around a close or a draining sign-out, sends one request. A first press after the draining began still sends one, as on main. This is done by taking `reportOnWay = false` out of `close()` again. The other way (a closed box refuses the lock) was considered and not taken, because it would refuse that first report. The orchestrator approved that the branch's own test "closing during the %s retry notice prevents either send" checks the flag after `await retry` instead of during it. Check that the flag stays set nowhere for good.
2. **863 (= 871):** a close during the notice inside `attempt()` sends nothing any more in a retry.
3. **862 (= 872):** a close during the notice inside `started()` returns 0 and keeps nothing.
4. **An open box behaves as on main.** 850, 851 and 855 stay repaired.
5. **860 (= 873):** the test of an answer that never goes out takes its time at the server's own call of `socket.setTimeout`. The right limit stays green with 600 ms of stand-still: straight after that call, straight before it, between connection and request, before the acceptance, from 0, 200 and 450 ms into the pause. A limit of 2.2 s is red with each of them and without. A limit that is never set is a clear red, not a hang. The wrapper passes the call on unchanged and touches no other test.

Run round 1's reproductions against the head and one or two planted faults of your own; caches off (jest `--no-cache`, Vitest `--no-fsModuleCache`), each proven loaded, in memory or on temporary copies; no tracked file stays changed.

The severity rubric of `docs/review-protocol.md` holds: a MAJOR needs a broken criterion above and a saved reproduction. Say for each finding whether it can be reached in ordinary use. What was the same on main is pre-existing. **Known, not to be reported again:** 763 (a limit counted in turns may last a little longer); the same file run twice at once on ONE database disturbs itself in "counts a deadlock made on purpose".

## Limits and result

As in `small-bundle-review-brief.md`, section "Limits and result", with these names: scratch `data/smallb2-s/` (Astra) or `data/smallb2-o/` (Opus), database `yaarian_smallb2s_test` or `yaarian_smallb2o_test`, new ids `F-T-048-880` to `884` (Astra) or `885` to `889` (Opus). The orchestrator runs the whole app suite, the whole `upgrade.test.ts` three times, typecheck and lint: do not repeat them.

Result: `t048.json` in your scratch with only `F-T-048-` ids (850, 851, 855, 860 to 863, 870 to 873 with their state, and your new ones), and one sentence in the summary on F-T-051-780/785. Then ONE verdict for the whole bundle at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
