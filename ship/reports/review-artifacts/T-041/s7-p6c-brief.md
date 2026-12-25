# T-041 S7 P6c: the open points of P6

All seven slices of P6 passed (`data/reviews/t041-s7-p6{a0,a1,a2,b1,b2,b3a,b3b}-opus-r1.json`; ready tests `s7-p6-opus-r1/holds.test.ts`, probes there and in `s7-p6-2-opus-r1/`). Eleven MINOR points.

Branch `agent/T-041-s7-p6c-open-points` from `e99b8268`. First commit: the reviewers' red probes (2394, 2403, 2408, 2415) as failing tests. Then:
1. **2415 first:** my own accepted request that waits for the phone keeps it busy for the asked side too: no other card, no yes on it (the reviewer's small fix, tried in 6,000 runs).
2. **2408:** the newest GOOD answer about my own state counts; a failed newer read does not throw away an older good one of the same session.
3. **2394:** at sign-out an "End" that had no answer goes out once more within the 5 s.
4. **2403:** a listener that throws never stops a Block or an End.
5. Tests: 2381; the nine of 2386 and 2395 (ready, look them through); 2409; 2421 (first "Block does not reach the cards" and `close` after a 401); the random runs of both runtimes as a test of the app (fixed seeds, a few seconds), if it stays small.

Not for you: 2416 and 2417 (the asker's machine; its builder does them with P4's review points).
About 300 lines; past 400 cut into behaviour and tests, tell me in one line and go on. Checks, commands (**no heredoc, no `sed`**, no variable in a redirect, short single steps), text (`data/pr-t041-s7-p6c-body.md`) and finish as before; the full app run once at the end.
