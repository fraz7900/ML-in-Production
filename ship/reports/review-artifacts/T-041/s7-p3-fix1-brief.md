# T-041 S7 P3, fix pass 1 (the asker's state machine)

Review round 1 at `3a3ff4c1`: P3a PASS, P3b FAIL (F-T-041-2151), P3c FAIL (F-T-041-2161); the rest MINOR. Findings with their fixes: `data/reviews/t041-s7-p3a-opus-r1.json`, `-p3b-`, `-p3c-` in the main checkout; probes, simulation and faults: `ship/reports/review-artifacts/T-041/s7-p3-opus-r1/` (`probes/findings.probe.test.ts`, `sim.ts`, `faults.cjs`).

**Two slices on top of `3a3ff4c1`, each under 400 lines:**

## P3d, behaviour (branch `agent/T-041-s7-p3d-fixes`)
**First commit: the reviewer's reproductions as failing tests** (`docs/review-protocol.md`): 2151, 2161 (its four), 2162, 2163, 2141, 2153. Then:
1. **2161 (MAJOR):** every id of every list, reply and event is remembered, also while leaving; `before` is taken when a tap's first POST goes out.
2. **2151 (MAJOR):** the input means "the join is over and was never connected, for whatever reason" (`joinOver`); each `join` gets exactly one of `joined` and `joinOver`; the machine has a timer of its own as a safety net (25 s from the `join`; then the usual ending and `endCall` once, since this run sent the request and never joined).
3. **2162:** `leaving` stays until "End" has any answer (200, 503, or none after 10 s): one more input. Meanwhile the new tap waits.
4. **2163:** the failures of a read and of a cancel carry the request's id, compared as in the replies.
5. **2152:** no second `join` for one request: a phone that turns busy during a join does not stop the join; the end of it decides.
6. **2153:** `online` and `foreground` are remembered while something hangs, and the read goes out as soon as it has failed.
7. **2141, 2142:** after a POST without an answer, two 503s or a 429 lead to the list, not to "not sent"; "Close" looks at the list there too; a request whose end is already known gets the usual ending.
8. **2144:** a clock that jumps does not lift the limit of 6 a minute (count by the timers, or treat a jump as "full").
9. **2164:** a waiting tap without network says "No connection. Trying again."

## P3e, what holds it (branch `agent/T-041-s7-p3e-tests` on top)
1. The reviewer's simulation as a test of the app: fixed seeds, some hundred runs, at most a few seconds, with the promises: never two joins, never two "End", never more than 6 creates a minute, always an end, no "End" or cancel for a request of the other phone, "not sent" never for a stored request.
2. The faults of 2143, 2154, 2165: each turns a test red, or is named with the reason why a right runtime cannot meet it.
3. **2155:** ONE list of what P4 must keep, in the head of `askMachine.ts` and in the text: the reviewer's nine points, and the place of question 16 (the user has not answered it yet: a is built).

No existing test is weakened or deleted; where a rule changed on purpose (2152), say which and why. If one of these points contradicts the plan or another, stop and show me. Checks, commands, texts (`data/pr-t041-s7-p3d-body.md`, `-p3e-body.md`) and finish as before; full app run once at P3e's head. Afterwards a fresh reviewer looks at the fixes only (round 2).
