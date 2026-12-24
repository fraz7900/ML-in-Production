# T-041 S7 P2d: the open points of joining, and taking a join back

P2b and P2c passed their review (`data/reviews/t041-s7-p2b-opus-r1.json`, `-p2c-`; probes, faults and ready tests in `ship/reports/review-artifacts/T-041/s7-p2b-opus-r1/`). Plan `t041-s7-screens-design.md`, section 10, the last part ("After the second review") holds here too.

Branch `agent/T-041-s7-p2d-take-back` from `a6dbe3f0`, about 220 lines, past 300 tell me.
1. **2283 first:** the 20 s limit always acts when its timer fires, whatever the clock says; if a check against a late timer is needed, it may only make the limit act earlier, never not at all. Test with a clock 1 ms short and one set back.
2. **2284:** `over` never leaves a call screen.
3. **2271, 2285:** the reviewer's ready tests for the eight faults that matter, looked through and taken over.
4. **`over` carries `silent`** instead of `blocked`: true after a block and after the person's own "End call" while connecting; then the caller shows no text.
5. **Taking a join back** (new, for "Cancel" while connecting): one method that stops a join which has not connected: media and room as after `over`, one "End" by the controller, no ended screen, and the word `over` with `silent`. After connecting it does nothing (then "End call" is the way). A block during a join: as now, no "End".
   What the reviewer noted: a pressed "Block" that the server refuses during a join sends no "End", and the other person waits up to 30 s. After a refused block the join is over all the same: send the one "End" then.
6. **2286:** the text says the truth about sign-out.
Friends' calls unchanged: the reviewer's comparison of the old and the new controller with random runs is in the folder; run it once against your head.
Checks, commands (no heredoc, no `awk` or `sed`, no variable in a redirect), text (`data/pr-t041-s7-p2d-body.md`) and finish as before.
