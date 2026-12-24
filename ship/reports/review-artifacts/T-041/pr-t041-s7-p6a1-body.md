## T-041 S7 P6a1: the asked person's requests, reads, timers and door

`agent/T-041-s7-p6a1-requests` @ `fc0c5bf7`

**For users:** nothing yet.

**Changes:** new `src/practice/AnswerRuntime.ts`: the machine's effects become requests with limits, reads and timers; events and returns become inputs; `yes`, `notNow`, `cancel`, `dismiss` and one snapshot.

**Tests and faults:** `practiceAnswerRuntime.test.ts`. 25 deliberate faults; 24 turn a test red. The one that stays green (close keeps the bus subscription) cannot be seen from outside, because the closed inbox ignores what arrives.

**Size:** 439 lines (201 source, 238 test), over the 400 limit.

**Limits:** joining is P6a2.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
