# F5d review S

Reviewed 881de50994e081d73cc659ce3747d61458092f6f..74e78f3630b5d51e07f7ac389dec5e8a158bbb83. Run from the worktree root with these files in data/f5d-s and shared built. Copy without cache/, node-compile-cache/ and npm/. Each invocation runs one Jest process at a time with --runInBand --no-cache. Each named run writes its own log.

## F-T-048-780

`python3 data/f5d-s/run.py receipt receiptbase`

The first run fails all eight cases and the second passes all eight. The second substitutes only the exact base safetyOutbox.ts (git blob cd8cc373bd77158942422c384481ab8bc85c9e1b), the only changed product file. The same probe and AppRoot run in both. remount.ts is the saved o/phone.ts helper with an added rebuild function using the same store and fetch.

One report arrives while the second form is open. No second report is accepted. SignedInApp stores a pending receipt in component state. Rebuilding the screen loses it. A temporary 403 suspended with the follow-up account status active also rebuilds this tree. In both cases the sign-in and outbox are unchanged and no form remains. A failed retry now reports [true,false] to listeners across the two completions. On the old line it was [true,true], and only the second event was presented. The assertions count iOS announcement calls or Android empty-to-filled live Notice transitions and check the visible line. See F5 710, F5b 741, and the F5d review question about a first recipient that disappears.

## Controls

- `python3 data/f5d-s/run.py saved near` replays the scoped original cases including P5 to P10 and tests eleven focused suites. The saved cases use the original tests and phone helper. P5 to P10 print observations in saved.log. The 217 committed tests passed. The mobile typecheck passed.
- `python3 data/f5d-s/run.py probe probeold` compares more orders with just the boolean reverted. The six failing head cases include arrivals while suspended and receipts waiting behind another form on suspension. Old failures are duplicate announcements on leaving chat and on a second 204 after retry timeout. Block reads the list twice and leaves chat on both.
- `python3 data/f5d-s/run.py old loseBlock loseSecond`, `python3 data/f5d-s/run.py repeatWords repeatEmpty`, `python3 data/f5d-s/run.py snapshotSkip closeAlways loseSnapshot m11_onlyUnseen`. Each substitutes one fault in memory. marks.txt records transformation and module execution. Failure counts in that order were 8, 1, 1, 4, 4, 3, 2, 1, 1 of 16. The originals are in faults.js. Each log identifies the failed assertion.

All HTTP, native UI and accessibility observations are simulated. No full app run, lint, native builds or live services.
