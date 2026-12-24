T-041 S7 P3e: the asker's machine, fix pass 1, what holds it

On top of P3d. Tests and one comment: no behaviour changes.

## What is added

- `__tests__/askSim.test.ts` with `test-support/askSim.ts`: the reviewer's simulation, shortened. 400 fixed seeds, about a second. Promises: never two joins or two "End", never more than 6 creates a minute, always an end, no "End", cancel or join for a request of the other phone that this phone had been told of before the tap's first POST, "not sent" never for a request the server holds open or accepted. One change against the original: the second phone takes the asker's last person and sentence, so that 2161 is reached. 20,000 seeds were also run once: nothing broken. The simulation alone catches 7 of the P3d faults.
- `__tests__/askHolds.test.ts`: short cases for the faults of 2143, 2154, 2165.

## The faults of the reviewer (2143, 2154, 2165)

Carried over to the code of P3d, each turns a test red. Two have no counterpart left:

- "a clock set back blocks sending": the limit no longer reads the clock (2144).
- "second join after ring, then talking": it is the fault "second join after busy" of P3d (2152), which is red.

Some cases feed what a right runtime never gives (a second answer to one POST): they hold the machine's guard, not a reachable path.

## For P4 (the same list as in the head of `askMachine.ts`, 2155)

1. Each `post`, `readOne`, `readList`, `cancelRequest` gets exactly one answer, also after "Cancel". Each `endCall` gets exactly one `ended` (200, 503, or none after 10 s).
2. One timer per name (`join`, `quota0` to `quota5` too); a new one replaces the old; a late one does no harm; they run on when the screen closes.
3. `failed` names its effect, and for a read or cancel carries the `requestId`.
4. `joinPractice`, after true: exactly one of `joined` and `joinOver`; before `joinOver` it has sent "End" where needed, so the machine sends none. With neither word the 25 s timer sends it once. After false, neither word.
5. `now` is the wall clock in ms; the limit is counted by timers.
6. Effects go out in order; waiting happens inside the machine.
7. A list with the other person's request goes to the asked person's machine too.
8. At sign-out state and timers are dropped, late answers ignored; an open request ends by its time. (Proposed here.)
9. Question 16 is unanswered: no input for leaving the app, so the request stays open (a).

## Checks

Full app run at this head: 171 of 171 suites, 2412 passed, 10 todo (the `phoneCallTest` case that failed once before passed). Typecheck, lint and `scripts/check.sh` pass. The reviewer faults and the P3d faults each turn a test red. No backend suite. 314 lines.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
