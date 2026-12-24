## T-041 S7 P2d: the open points of joining, and taking a join back

**What this brings for users:** nothing yet. Practice screens stay off; no switch is touched.

**What changes**
- The 20 s limit on a join acts when its timer fires, whatever the phone's clock says. The clock can only make it act sooner.
- `over` never leaves a call screen. This also holds for "End call", the person's own "Block", another request's call and a failed microphone while connecting. Earlier, "Block" while connecting kept the screen.
- `over` carries `silent`: true after a block and after the person's own end (End call, taking the join back, sign-out). False after a 401, a server end, a failure and the limit.
- New `takeBackPractice(callId)`: stops a join that has not connected, sends the one "End", says `over` (silent). It returns a promise that settles when that "End" has any answer, or after 10 s. It never rejects. With nothing to take back it does nothing and settles at once.
- A "Block" pressed while connecting that the server refuses now sends the one "End". The failure goes to the box, because there is no call screen to say it.

**Sign-out, as it is**

| How | "End" sent | Word |
|---|---|---|
| The person signs out | yes | `over`, silent |
| The server answers 401 | no | `over`, not silent; the server ends the call after its 30 s |

**Tests and faults:** one deliberate fault per promise (the timer asks the clock; the screen is kept; each half of `silent`; the refused block; the take-back guards, its wait and its rejection; the box) and the reviewer's eight cases of F-T-041-2271, 2285. Each fault turns a test red.

**Results:** app tests pass (168 suites), typecheck, lint and `scripts/check.sh` pass. The friend-call comparison (4,000 random runs) shows no difference. One older test ("A4 ... quiet-window save", `clientSync.acceptance`) went red in some fault runs and passed in every run without a fault.

**Limits:** nothing tried on a phone or a server. The 20 s still has to be checked against the joins measured in the phone test (T-039) before practice calls are switched on.

**What P4 and P6 must keep**
- After `joinPractice` returned true there is exactly one of `connected` or `over`; after `over`, send no "End".
- "Cancel" while connecting is `takeBackPractice`. Wait for its promise before sending a new request.
- The promise is only about an "End" that this call of the method sent. If the join had already failed or timed out, it settles at once, although that "End" may still be on its way.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
