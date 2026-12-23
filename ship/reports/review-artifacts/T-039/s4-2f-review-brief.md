# T-039 S4.2f: the repairs of the phone screens before the MEASURED test (D-446): first review

The app's test screen lets two real Android phones find each other and call. It exists only in a development build. The user tries the version before this one by ear; before the later, measured test its open points were repaired. An ordinary quality review of our own test tool.

- **Head `fc847300`** (`agent/T-039-s4-2f-b-tests`), checked out in your folder without a branch; packages installed, shared code built. **One object, one result: `81efe59c..fc847300`**: the code `81efe59c..de7bc4fb` (319 lines, only `projects/yaarian/apps/mobile/dev/` and its tests) and the tests on top (459 lines). The size is accepted.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-2f-brief.md` (what was asked, with the rule behind the points), `pr-t039-s4-2f-body.md`, `phone-screens-r3-brief.md` (what the screen is for), `s4-1-2a-review-brief.md` (settled points and ALL RULES: they hold for you, only head, IDs and paths differ), `t039-s4-line-format.md`, `phone-session-guide.md`. Findings of the last round: `data/reviews/phone-screens-astra-r3.json` (1141, 1144, 1241, 1261, 1381 to 1388) and `phone-screens-opus-r3.json` (1361 to 1366), their tests in `phone-screens-astra-r3/` and `phone-screens-opus-r3/`.

## Judge, in this order
1. **Does a tap always reach the app's own controller first?** End, Block, Accept with every failure of the watching around it (line, reading, count, listener), in the order of the really mounted screen. Does the microphone stop?
2. **The state that now lives with the session** (`dev/callMemory.ts`, a WeakMap on the runtime): a screen built anew in every phase of a call and of a Block; two sessions one after the other on the same phone; sign-out; a new run of the command. Can anything of an old call or of another person reach a new one? Can Call stay away for ever, or come back too early?
3. **Words and button never contradict each other**, and the words after a failed or unknown Block are true: try all states, also those that the author's table does not hold.
4. **1366:** the call ends at once when the screen goes away in the background. Read React Native's source for the real order of events on Android; can it end a call that should go on (a permission question, the notification shade, a rotation, a short look at another app)?
5. **Is each named finding closed,** tried by yourself, and does its test go red with its fault?
6. **What did the change break?** Pairing, the six calls, the report to the computer.
7. The author's proposals for the guide (end of the text or in the message below): is each sentence right for a person who knows nothing about code?

The author's open points: a Block confirmed only late writes no `blocked` line; after a removed screen the last lines come only when a screen is built again. Both concern only the report to the computer. Say if one of them would spoil a measured run.

The author's proposals for the guide: at the Block step "Phone B may first show 'Blocking…', for up to 30 seconds. Wait."; new row "We don't know whether the block arrived…": tap Block or Try again if shown, and if the sentence stays and neither is there, stop the command and start it again; new row "Ready…" with "The block did not arrive.": Call again, accept, Block again.

- For runs with deliberate faults in Vitest add `--fsModuleCache=false` (Vitest 5 keeps transformed code on disk even with `--no-cache`); for Jest use a cache folder of your own for each fault.
- "decision" stays null in the result. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let a person use these screens for the measured test.
