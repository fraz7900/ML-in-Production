## T-041 S7 P6a0: what both practice runtimes need, in one place

`agent/T-041-s7-p6-answer-runtime` @ `440e7041` (after the ordinary merge `34c5e892` of P4c and P5e)

**For users:** nothing yet; practice screens stay switched off.

**Changes:** new `src/practice/runtimeParts.ts` (inputs one at a time with a clock that never goes back, timers, a limit for a request, the snapshot, "another call"). `PracticeRuntime.ts` and `askJoiner.ts` use it. Behaviour of P4 is unchanged.

**Tests:** P4's tests are unchanged and pass. No new faults: this is a move.

**Limits:** none known.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
