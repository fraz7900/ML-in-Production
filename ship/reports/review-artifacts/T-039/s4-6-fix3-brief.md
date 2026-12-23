# T-039 S4.6, last small correction (the user's decision D-386 (a)): the program that slows down the USB connection

You know this program. Same folder and branch, base `f855b866`. Findings: F-T-039-661 (MAJOR), 662, 663 in `/home/fraz79/projects/paseo-trial-repo/data/reviews/s4-6-opus-r3.json`; the reviewer's scripts, among them a repair that was tried: `ship/reports/review-artifacts/T-039/s4-6-opus-r3/` in the same checkout (`fix.mjs`, `exact.mts`, `random.mts`, `real.mts`, `cases.mts`).

**What must be true, whatever is changed and when:** a message of n bytes never arrives sooner than the delay plus n / rate, with the settings that hold when it sets out; what had not arrived when an interruption begins sets out when it ends. **The link may look a little worse than it is, never better.**

1. **661:** after an interruption the waiting pieces are booked again with the rate and the delay that hold then, not with those of their first booking. The same when the rate is lowered just before the interruption or during it, in both directions, over several connections.
2. **662:** (a) a connection that was cut off during an interruption costs the others nothing; (b) a delay that was lowered before it does not leave the link empty. If one of the two needs more than about ten lines, leave it, say so in the file and the text: it is the safe direction.
3. **663, two tests:** several booked pieces around an interruption, with an upper limit that a double count exceeds; and a rate lowered during an interruption, with a lower limit. Both red without their line.

Then the reviewer's `exact.mts`, `random.mts` and `cases.mts` adapted in your scratch: no message too early in all runs; say how much too late at most.

About 60 lines, past 100 tell me first. Virtual clock where the tests have one; real sockets with generous limits; nothing may depend on a fast computer. No phone, no `adb`. Checks: the program's tests, the scripts' type check, lint, `bash scripts/check.sh`. Push once; text `data/pr-s4-6-body.md`, without results of reviews. Commands as before (write tool, short plain commands, no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported; nobody uses `dcg allow-once`). Nobody pushes to `main`, force-pushes or deletes it. Short final message: head, lines, results, open points.
