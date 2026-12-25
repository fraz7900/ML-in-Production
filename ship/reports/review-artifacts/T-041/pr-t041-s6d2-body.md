## T-041 S6d2: a practice call against the real LiveKit, and the connections measured

Stacked on `agent/T-041-s6d1-whole-way` (2d2ae30b). No server code changes.

### What this brings for users
Nothing yet: practice calls stay switched off.

### What changes
- `scripts/e2e-practice-call.ts`, now part of `test:e2e`: practice calls are refused while off; switched on in the run's own database only; ask, yes, both tokens, both join the local LiveKit and hear each other, hang-up, no token afterwards; ask, "not now", the asker reads `closed`.
- `scripts/e2e-media-run.ts`: the function that starts the media child, moved out of `e2e-consent-call.ts` so both scripts use it.
- Backend README: how an operator switches practice calls on and off, what must hold before, the log words, what to do before a rollback.

### The connections, measured once (not committed, not in CI)
Setup: the app with all its loops (maintenance pass with the deletion, ring sweep with the talk sweep, must-end loop, the loop for abandoned calls, notice jobs) and its webhook listener, pools of the configured sizes, local Postgres. The room service is a stand-in that takes 100 ms for each call. 50 people with real sockets, 90 s: twice over, ten people ask the same person at once, who says yes to one and "not now" to up to three; eight pairs of friends ring, accept or let it run out; both get tokens and join events; restrictions by SQL end calls; accounts are closed.

"Slow": the first connection of the named pool takes 200 ms for each statement, from the moment the server is up.

| Run | Pool | Size | Highest in use | Most in line | Longest wait | Checkouts failed |
|---|---|---|---|---|---|---|
| normal | requests | 10 | 10 | 11 | 132 ms | 0 |
| normal | maintenance | 3 | 3 | 5 | 40 ms | 0 |
| slow maintenance (435 statements) | requests | 10 | 10 | 9 | 95 ms | 0 |
| slow maintenance | maintenance | 3 | 3 | 6 | 55 ms | 0 |
| slow requests (999 statements) | requests | 10 | 10 | 9 | 181 ms | 0 |
| slow requests | maintenance | 3 | 3 | 2 | 208 ms | 0 |

The sign-in pool (3) had up to 18 in line in every run, longest wait 172 ms; the delivery pool never used more than 2.

| Run | Joins | Undecided or wrongly removed | Median | 95th | Longest |
|---|---|---|---|---|---|
| normal | 314 allowed | 0 | 131 ms | 161 ms | 1115 ms |
| slow maintenance | 318 allowed | 0 | 125 ms | 1314 ms | 3518 ms |
| slow requests | 322 allowed | 0 | 133 ms | 202 ms | 328 ms |

At the end of each run no join event, room clean-up or live call was left.

Requests that did not succeed:
- All runs: "ask" 409 `practice_off` (the person was restricted by the script) and closing 429 `rate_limited` (the registration limit of a line; expected with repeated closings).
- normal and slow maintenance: one hang-up 503 (the reply to "End" while the room is not yet cleaned up, D-444).
- slow requests: one "ask" 503; one closing 503 and the longest single closing 33.8 s with its repeats, because a closing has 5 s and each of its statements on the slow connection takes 200 ms; one `delivery_dropped`; three "not now" answered 409 or 404 (the request had ended and was deleted, retention set to 0 for the run).

With the slow connection in place from the start, the server did not start: its migrations passed Fastify's 10 s for a plugin.

**Recommendation: keep 10 and 3, and give the join check and the must-end loop no connections of their own.** No checkout failed and every join was decided. The margin that shrinks is the join check's 5 s: with one slow maintenance connection the longest join took 3.5 s. Two or more slow connections were not measured.

### Results
At the head, 9b0e0573:
- `npm run test:e2e` passed (28 `PASS` lines, exit 0); typecheck and lint clean; `bash scripts/check.sh` passed.
- No full backend suite: no server code changed (it runs at the end of S6d3, which has this branch in it).

### Limits
- One measurement of each setup, on one developer machine, with a stand-in for LiveKit's control calls. A second normal run overlapped another agent's full suite and is not used.
- The 50 people act from one process beside the server, so the waits include its own load.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
