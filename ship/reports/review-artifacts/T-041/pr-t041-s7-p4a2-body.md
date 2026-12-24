T-041 S7 P4a2: the asker's runtime, "End", the join port and sign-out

On top of P4a. Still nothing creates the runtime.

## What is added

- **"End" (point 2 of the list):** sent by one side. `AskJoiner.stop(callId)` stops a join still being tried and gives the controller's "End" if it holds the join; else the runtime sends its own. Any answer or failure counts as `ended`, and so does none for 10 s.
- **The join port (points 4 to 6):** `AskJoiner` with `join`, `stop`, `close`; P4b implements it. The machine's 25 s net starts only when the joiner says `held` (`joinPractice` returned true).
- **Sign-out (point 10):** `cancel` is fed to the machine and the runtime waits until nothing is left behind: an open POST is waited for and cancelled, a waiting or unsure request cancelled, a yes not yet with the controller gets one "End". A join the controller holds is left to the calls' own sign-out. The scope cuts at 5 s; then every timer and answer is dropped.

## Not done

The reviewer's simulation with the real runtime in place of the model: the runtime answers by promises, so the simulation would have to be rewritten as an asynchronous one. Not cheap, not done.

## Checks

30 tests of the runtime and surface; typecheck, lint and `scripts/check.sh` pass; the deliberate faults each turn a test red, but one (an answer taken after `close`, which nothing can see). No full app run (once, at the end of P4).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
