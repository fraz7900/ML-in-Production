# The phone screens as a whole: THIRD and last round, after the narrow pass S4.2e (D-438, D-439)

The app's test screen lets two real Android phones find each other and call. It exists only in a development build that the computer's phone command serves. After this round a person uses it with their own two phones, by ear (D-443): do both hear each other, does End and Block stop it. An ordinary quality review of our own test tool.

- **Head `81efe59c`** (`agent/T-039-s4-2e-last-pass`), checked out in your folder without a branch; packages installed, shared code built. **Your object is `bcad6ac3..81efe59c`**, above all the last pass `34b097c3..81efe59c` (350 lines, more than half tests).
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-1-2a-review-brief.md` (what the screen is for, what is settled, what to judge, and ALL RULES: they hold for you, only head, IDs and paths differ, and there is one result, not two); `s4-2e-brief.md` (what the last pass had to do); `pr-t039-s4-2e-body.md` (what it did, and the table for the person); `t039-s4-line-format.md` with its two clarifications. Findings of round 2 in `data/reviews/`: `phone-screens-astra-r2.json` (1141, 1144, 1261 to 1267) and `phone-screens-opus-r2.json` (1241 to 1248), scripts in `phone-screens-astra-r2/` and `phone-screens-opus-r2/`.

## Judge, in this order
1. **Is each of 1141, 1144, 1241 to 1248 and 1261 to 1267 closed,** tried by yourself, also in a wider form?
2. **What did the last pass break?** Above all what touches the call itself: `controller.blockPeer` and `runtime.finish` are now wrapped by the test screen while it is shown, two wrappers one over the other: order, giving back, an error inside, the screen closed in the middle, a second call. Call is not offered while a block is on its way: can it stay away for ever? The consent read with its own time limit.
3. **The microphone:** does it stop at End from either side, at Block, at a lost connection, when the screen or the app goes away?
4. **The table for the person** (in `pr-t039-s4-2e-body.md`): each line against the code, first call and second call, both phones. A sentence that is not on the screen, a button that is not there at that moment, or a step on the wrong phone is a finding.
5. **Fakes that are kinder than the real thing,** as a sample.
6. **A list for the first try with real phones:** what will most likely go wrong, what the person sees then, what we should look at. Wanted from you also if you find nothing.

Known, not findings: the verdict on the computer is built anew later and is not used in the first try (D-443); 1244 is settled by D-439; an existing account and a server fault show the same sentence; the app in the background, the kept room and track have no test; nothing has run on a real phone.

After this round an open MAJOR goes to the user as a question. Judge neither harder nor softer because of it: what spoils only the report to the computer is MINOR now, because the first try does not use it; what lets the microphone run on, calls or accepts by itself, leaves the person stuck, or tells them something false that costs the try is MAJOR (with a reproduction).
