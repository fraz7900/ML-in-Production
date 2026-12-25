# T-041 S7 P4, fix pass 1 (the asker's runtime), with the open points of the asker's machine

Review round 1 at `84e4263d`: P4a, P4b, P4c PASS; P4a2 FAIL (F-T-041-2355). Findings with their fixes: `data/reviews/t041-s7-p4a-opus-r1.json`, `-p4a2-`, `-p4b-`, `-p4c-`; also open from before: `-p3f-opus-r1.json` (2326 to 2328), `-p6b3a-opus-r1.json` (2416, 2417). Probes, simulation, faults, logs: `ship/reports/review-artifacts/T-041/s7-p4-opus-r1/`.

**The code has moved on since your P4c:** the shared parts lie in `practice/runtimeParts.ts` (P6a0), the asked person's side, the screens (P7, P8) and the texts exist. **Base: `19cb7a07`** (`agent/T-041-s7-p8b-wired`, P4c is in it). Two others build at the moment: P11 (the time of the call: `CallLayer`, `CallOverlay`, `callUi`) and P5a3 (`answerMachine.ts`): keep out of these files.

Two slices, each under 400 lines; count BEFORE you write the last tests.

## P4d, behaviour (branch `agent/T-041-s7-p4d-fixes`)
**First commit: the reviewer's reproductions as failing tests** (2355, 2363, 2364, 2365, 2366 and those of 2326, 2328, 2416, 2417 that exist). Then:
1. **2355 (MAJOR):** a new `join` stops and forgets the timer of the join before it; look for every other timer or wait that could outlive its request.
2. **2363:** a read of the call that hangs is broken off and repeated within the 8 s, and at once at `online`.
3. **2364:** a yes that could not be joined within 10 s because of a ring that was there already sends the one "End".
4. **2365:** sign-out waits for the joiner's own "End" too, within the 5 s.
5. **2366, 2367:** as the reviewer says; the name is forgotten at the end and at close.
6. **2346:** `ask()` says the truth.
7. **"Close" is not "Cancel"** (the reviewer's answer 7): a "Close" that was drawn for an ending never ends a call that has just begun to join because of a late yes: `dismiss` counts only for the phase and request it was drawn for.
8. The machine: **2326** (a clear answer 409, 429 or 4xx to the last POST clears the doubt of an earlier 503 only if the server would have found a stored request by its key: look at the server's order, `git show 10c9219c:projects/yaarian/services/backend/src/talk/routes.ts`; if it cannot be known, leave it and say why), **2328** (after two 503 the list is read before "not sent"), **2416**, **2417**.

## P4e, what holds it (branch `agent/T-041-s7-p4e-tests` on top)
2347, 2356, 2368, 2372, 2327: each fault turns a test red, or is named with the reason. The reviewer's simulation of the real runtime as a test of the app, if it stays small: fixed seeds, a few seconds, good network: no accepted request is lost.

No existing test is weakened; where a rule changed on purpose, say which and why. If a point contradicts the plan or another, stop and show me. Checks, commands (no heredoc, no `sed`, short single steps, no long chained lines), texts (`data/pr-t041-s7-p4d-body.md`, `-p4e-body.md`) and finish as before; the full app run once at P4e's head. The repository is public: no personal or device details in commits and texts. Then a fresh reviewer looks at the fixes only (round 2).
