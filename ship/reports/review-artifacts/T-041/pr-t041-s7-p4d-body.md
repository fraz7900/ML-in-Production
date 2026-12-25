T-041 S7 P4d: fix pass 1 of the asker's runtime (switched off)

Base `19cb7a07`. First commit: the review's reproductions as failing tests (13 of 13 red), then the fixes. `PRACTICE_SCREENS_ENABLED` stays `false`.

**Fixed**
- F-T-041-2355 (MAJOR): a new join stops the 25 s net of the join before it. The other timers were looked through: each is replaced by name or checks its phase when it fires.
- 2363: a read of the call that hangs 3 s is broken off and sent again, inside the same 8 s; at `online` at once. Such a repeat uses up none of the pauses 1, 2, 4 s.
- 2364: a yes that stays blocked by a ring or call for 10 s now sends the one "End".
- 2365: sign-out waits for the joiner's own "End" too, within the scope's 5 s.
- 2366: the joiner counts the join as held while the controller takes it, so a "Cancel" from a listener takes it back: one "End".
- 2367: the joiner forgets the attempt, with the name, when it is over or closed. No test: nothing outside can see it.
- 2346: `ask()` says false when the tap is not taken.
- "Close" is not "Cancel": `dismiss()` acts only at an ending, and Android's back button at an ending is "Close". A late yes since the drawing is no longer cancelled.
- 2326: a 409 or a typed refusal to the same key, after 503s only, clears the doubt. Server order at `10c9219c`: sign-in, then the key, then the other reasons. A 429 does not clear it (the rate limit answers before the key is looked for), and neither does anything after a lost reply (that POST may still be on its way).
- 2328: after two 503 the list is read before "not sent".
- 2416: a 409 to my ask while I am in a call closes it without a text.

**Rules changed on purpose, with their tests**
- Two 503: "not sent" only after the list (`askMachine` rule 2, `askHolds` 2165, `practiceRuntime` "Try again").
- Android's back at an ending or an open request calls `dismiss`, not `cancel` (`t041-s7-p7b`).
- The stand-in joiner in `practiceRuntime.test.ts` has the two new methods.

**Open**
- F-T-041-2417 (orchestrator: option a): a request I put away with "Not now" stays put away when I then ask that person. The plan shows their card; the builder of the asked side does that after P5a3, in `answerMachine.ts`. The asker's list result already reaches the asked side.
- 2326: the cases "one 503, then Cancel" and "503, then 429" cannot be told from a hidden success and stay. A 503 whose COMMIT is still running when the 409 is answered is not ruled out.
- 2416: a 409 that arrives after the call has ended still says "You may be in a call on another device."

**Checks**
- Full app: 201 suites, 2926 passed, 10 todo. Typecheck and lint pass.
- No backend run, no phone run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
