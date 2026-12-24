## T-041 S7 P6a2: the asked person's join, take-back and sign-out

`agent/T-041-s7-p6a2-join` @ `87b08d9f`

**For users:** nothing yet.

**Changes:** new `answerJoiner.ts` (one `joinPractice` for each try, take-back through the controller, a busy phone read again, a ring never declined). `AnswerRuntime.ts`: the accept is broken off at its limit; sign-out declines nothing and ends what this session accepted and never joined.

**Tests and faults:** `practiceAnswerJoin.test.ts` with the real controller. Three tests added to `practiceAnswerOpen.test.ts` for F-T-041-2337. 20 deliberate faults, all red. The fourth fault of 2337 (`settle` drops every effect, not only the read) cannot be reached: the only step where `settle` meets an effect has the read alone.

**Size:** 409 changed lines with the 2337 tests, 394 without.

**Limits:** not tried on a phone.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
