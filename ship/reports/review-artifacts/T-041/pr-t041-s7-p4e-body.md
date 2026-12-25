T-041 S7 P4e: what holds the asker's runtime (tests only)

On top of P4d. No source file changes.

**Added**
- F-T-041-2347: a failed read, list and cancel each reach the machine; the `received` event; `foreground` is not `online`; `dismiss`, `cancelOpen`.
- 2356: an "End" without an answer is broken off after 10 s; no timer is left at close. Two joins one after the other are in P4d's 2355 tests.
- 2368: the end of another call, `stop` for another call, `Cancel` breaks off the read, the 10 s of waiting with an ended screen and `call.ended`, a silent end of the join.
- 2372: the machine's "End" and the joiner's "End", through the real factory.
- 2327: a new key starts without doubt; ids of a late answer are remembered; a final word after refused POSTs; silent `joinOver` against `joined`; and a 409 after a lost reply keeps the doubt (P4d's 2326).
- A short form of the review's simulation (`askSimRuntime.test.ts`): 150 fixed seeds, real factory, runtime, joiner and controller, good network, rooms that sometimes fail. No accepted request is lost, none is ended twice, nothing stays stuck. With the 2355 fault put back it is red.

**Faults:** 26 put in one at a time, each turns a test red.
Not held, because nothing outside can see them: "held" not reset between joins (call ids never repeat), `retry` during sign-out (the "Cancel" before it leaves nothing to retry), heard events or a listening joiner after close, and 2367 (the forgotten name).

**Checks**
- Full app at this head: 202 suites, 2948 passed, 10 todo. Lint, typecheck, `check.sh`: pass.
- No backend run, no phone run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
