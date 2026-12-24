T-041 S7 P4b: the asker joins

On top of P4a2. Still nothing creates the runtime: the factory with the switch and the wiring follow, after P2d.

## What is added

`practice/askJoiner.ts`:
- **The yes (point 2):** `GET /v1/calls/:id` at once, then after 1, 2 and 4 s, 8 s in all, then one "End" and `joinOver`. 403, 404 and `call.ended` end it without an "End".
- **A busy phone (point 5):** the controller is asked to read its calls again, then `joinPractice` once a second for 10 s; then one "End" and `joinOver`. A ring is never declined.
- **`callSlot` (point 3):** other calls only; this call counts from the moment its word is said; an ended call with its screen up counts as `talking`.
- **The name (point 5 of the brief):** from the tap to `joinPractice`; the controller keeps it for the call screen and says "Someone" without one. No profile or friends are read.
- **Taking back:** a join not yet with the controller is stopped here; one it holds goes through `takeBack` (an injected function until P2d is merged).

## Checks

18 tests with the real call controller, runtime and machine; typecheck, lint and `scripts/check.sh` pass; the deliberate faults each turn a test red, but two that nothing can see (a second word: the controller says each once; the safety timer armed after a word: the machine ignores it). No full app run (once, at the end of P4).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
