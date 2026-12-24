# T-039 S4.2f after fix pass 1: second look at the phone screens

The app's test screen lets two real Android phones find each other and call. It exists only in a development build. An ordinary quality review of our own test tool before the MEASURED test. First round of `fc847300`: Opus PASS (4 MINOR, F-T-039-1521 to 1524), Astra FAIL (3 MAJOR: 1541, 1542, 1545; MINOR 1543, 1544, 1546 to 1552). One fix pass followed.

- **Object: `fc847300..1a3f275c`** (branch `agent/T-039-s4-2f-fix1`), +408 -73, only `projects/yaarian/apps/mobile/dev/` and its tests. The size was accepted while it was built.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-2f-fix1-brief.md` (what was asked, with the idea behind it), `pr-t039-s4-2f-fix1-body.md` (what was done), `s4-2f-review-brief.md` (the first round: its section "Judge" and ALL ITS RULES hold for you, only object and IDs differ), `s4-1-2a-review-brief.md` (settled points), `t039-s4-line-format.md`, `phone-session-guide.md`. Findings: `data/reviews/s4-2f-opus-r1.json`, `s4-2f-astra-r1.json`; tests in `s4-2f-opus-r1/` and `s4-2f-astra-r1/`.

## Judge, in this order
1. **1521 to 1524 and 1541 to 1552: fixed?** Each again with its status, tried by yourself, also in the neighbour case.
2. **A tap still always reaches the app's own controller first,** and the microphone stops at End and Block, whatever the reporter, the wrapped request or a gone screen does. The panel now briefly wraps `api.block` to see the request's own error: can that wrap stay behind, catch another request, change what the app does, or hide an error?
3. **One reporter for each session:** made once, stopped once; two sessions one after the other on one phone; sign-out in a call; a rebuilt parent in every phase; nothing of an old session or call is written into a new one; no timer and no listener is left.
4. **"Not known" until settled:** can a person be left without a next step? The author names one case that now needs a restart of the command (reply lost, no `block.applied`, ended call already closed): how likely is it in a real test over a USB cable, and does the sentence on the screen say what to do? Never "blocked" when it is not known, never "did not arrive" when it may have.
5. **Older assertions that were changed** (wiring, 1382, 1383, 1141, 1366): was the old expectation wrong, or has a protection been lost?
6. **`phoneCallTest.test.ts` failed in two of three full mobile runs** and passes alone. The author suspects a 30 s limit under load. Is that so, by reading the test? Name the cause and the smallest repair (backlog, out-of-diff, unless this change caused it).
7. **The six sentences for the guide** (below): is each right for a person who knows nothing about code?

The sentences:
1. At Block: "Check that both phones have gone quiet. If the other phone still shows the clock or 'Waiting…', tap End call there at once, then Close."
2. "Blocking…": "Wait. It can take up to 30 seconds."
3. "We don't know whether the block arrived…": "If the other phone still shows a call, tap End call there, then Close. If a red box shows Try again, tap it. This attempt does not count. If there is no red box and the sentence stays, stop the command and start it again."
4. "Check the cable … We don't know yet whether the block arrived.": "Check both cables and that the command is still running, then wait 15 seconds."
5. "Ready…" with "The block did not arrive.": "On the other phone tap End call, then Close. This attempt does not count. When both show Ready, tap Call again here, Accept on the other, and Block when both clocks run."
6. Five-minute call, from 4:00: "The phone asks 'Still hearing the other side? Tap once more.' On each phone tap 'I hear the other side' again. Without this second tap the long call does not count."

- "status": open, fixed, not-fixed, regressed; "decision" stays null. The computer is busy: single test files, `--runInBand`, no full suite; a Jest cache folder of your own for each deliberate fault. Your files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, ports or the adb server.
- Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let a person use these screens for the measured test.
