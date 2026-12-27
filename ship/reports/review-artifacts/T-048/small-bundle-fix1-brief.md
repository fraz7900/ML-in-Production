# Fix pass 1 of the small bundle (T-048, T-051). VERY SMALL

Read first `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`, then `small-bundle-brief.md` beside this file (its limits hold here too). Answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop until the orchestrator says go.

- **Branch** `agent/T-048-small-bundle`, from `26d5bd38b36b27bdf8a36335ef9c425fed4c85c5`. Scratch `data/small-bundle2/`, own database `yaarian_smallbundle_test`.
- **Reviews of that head:** Opus PASS (`small-bundle-o/`, `data/reviews/t048-smallb-opus.json`), Astra FAIL with two MAJOR, 860 and 861 (`small-bundle-s/`, `data/reviews/t048-smallb-astra.json`), both in the main checkout.

## App, `apps/mobile/src/viewmodel/safetyOutbox.ts`

1. **F-T-048-861 (MAJOR, = 870):** `close()` sets `reportOnWay` back, and with it frees the lock "one report at a time". A second "Send report" while the sign-out drains sends the same report twice. **Take that reset out of `close()` again** (orchestrator's decision; the first brief never asked for it). The other way that the reviewers tried, to refuse the lock when the box is closed, would also refuse a FIRST report pressed after the close, which main still sends: not that one. In a retry the flag is set back by its own `finally`, so nothing stays set.
   Approved for this alone: the test "closing during the %s retry notice prevents either send" checks `reportOnWay` after `await retry` instead of during it. Everything else in it stays.
   New tests, with the panel as in the reviewers' cases: the same drawn "Send report" pressed twice around a close or a draining sign-out sends one request; a first press after the start of the draining sends one request, as on main.
2. **F-T-048-863 (= 871):** `attempt()` tells the listeners once more, after the guard in `sendAgain()`. If one of them closes the box there, nothing is sent any more.
3. **F-T-048-862 (= 872):** `started()` tells the listeners through `toBox()`, after its guard. If one of them closes the box there, `started()` returns 0 and nothing is kept.

The exact lines that the reviewer tried in memory stand in the findings. An open box behaves as before.

## Server test, `services/backend/src/upgrade.test.ts` only

4. **F-T-048-860 (MAJOR, = 873; belongs to T-051):** the test takes its time in a listener of its own, after the server has set its limit. A stand-still between the two turns a healthy server red; taking the time before it would hide a limit that is too short. So take the time where the server sets the limit: in a listener added with `prependOnceListener("upgrade", …)`, wrap `socket.setTimeout` of that one socket so that the first call with a limit above 0 notes the time and passes everything on unchanged. The rest of the test stays: the waits, `held`, `letGo`, 2,500 ms. A limit that is never set is a clear red with its own words, not a hang.

If this way does not work as described, stop and say what you measured.

## Proof

1 to 3: the reviewers' reproductions as tests in `__tests__/safetyOutboxClose.test.ts`, red first for the right reason, then green unchanged; each new guard planted away by itself, and the reset planted back into `close()`, turns a test red. The four tests that are there stay as they are, except the one moment named in 1.

4, cache off, each proven loaded:

| Fault or stand-still | must be |
|---|---|
| right limit, 600 ms of stand-still: after the server's `setTimeout` line; before it in the same listener; between connection and request; before the acceptance; from 0, 200, 450 ms into the pause; request only after the pause | green |
| limit 2.2 s, without stand-still and with each of the same ones | red |
| limit never set | red with its own words |
| no fault, the whole file | green, three times, two of them on one shared core |

If one row cannot be reached by any version of this test, say why and what you measured instead of forcing it.

Then the whole app suite (`--no-cache`), typecheck, lint. One commit for the app, one for the test, with your trailer; `git push origin agent/T-048-small-bundle` once, without `-u`. Report the full head, the tables, what you did not run, and what changes in the text for the pull request. Leave the scratch until it is copied.
