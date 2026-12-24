# T-041 S7 P3f: the open points of round 2 (the asker's machine)

Round 2 at `e05d02ac`: both PASS, 2151 and 2161 fixed. Five MINOR points: `data/reviews/t041-s7-p3d-opus-r2.json`, `-p3e-`; probes in `ship/reports/review-artifacts/T-041/s7-p3-opus-r2/`. Plan: section 10, also its last part ("After the second review"), which holds for both machines.

Branch `agent/T-041-s7-p3f-open-points` from `e05d02ac`, about 200 lines, past 300 tell me. First commit: the reviewer's reproductions (2251, 2252, 2253) as failing tests. Then:
1. **2251, before everything else** (it can end a running call of the other phone): a request found in a list is mine only if one of my POSTs can have made it: at least one POST of this tap got no clear answer. If every POST was clearly refused (503, 409, 429, 4xx: nothing stored), nothing in the list is mine, whenever it was first met. Say in the text what stays possible.
   Check that a 503 at the COMMIT (the server's design, section 3: "a 503 can, rarely, hide a request that was stored") is not lost by this: if it cannot be told apart, a 503 counts as "no clear answer"; then keep the rule for the others and write down the rest.
2. **2252:** within 10 s after `joinOver`, a create that meets 409 `conflict` is sent once more after 2 s with the same key, before any text is shown.
3. **2253:** a list or read that went out before the tap, or before "Cancel", never answers for what came after.
4. **`joinOver` carries `silent`** (plan, last part, point 1); a refused join is repeated with a pause (point 2), if this machine sends it at all.
5. **2255:** the six faults, the late `join` timer first. 
6. **2254** in the list for P4: any answer to "End" counts as ended; a join that ends before `joinPractice` has returned; `over` by a block; `endCall` stops a join still being tried; and my two decisions: `joinPractice` false because the phone is busy: try again for up to 10 s when the slot becomes free, then the one "End" and `joinOver`; at sign-out wait up to 5 s for an open POST and cancel what it tells.
Checks, commands (no heredoc, no `awk` or `sed`, no variable in a redirect), text (`data/pr-t041-s7-p3f-body.md`) and finish as before.
