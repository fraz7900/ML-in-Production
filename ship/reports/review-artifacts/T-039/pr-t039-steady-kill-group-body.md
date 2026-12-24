T-039: the unsteady "kills child group of execLiveKitScript on abort" test (F-T-039-886, 887)

## What this brings for users
Nothing. It is about the phone test tool and its test.

## Cause
A background child in a bash script ignores SIGINT. On abort the tool waited for the pipes to close; the child got SIGKILL after 2 s, and its pipes closed before it was gone from the process table (seen still running or not yet collected). The test looked at once and sometimes found it. With 48 busy threads on 16 cores: 5 failures in 30 runs.

The same code had a real fault: a child that ignores SIGINT and holds no pipe (output sent elsewhere) let the tool return at once, cancel the SIGKILL, and leave the child running. A new test shows that on every run, without load. Today's `phone-test-livekit.sh` starts no background child, so nothing is known to have outlived a real run.

## Fix
- `phone-test-servers.ts`: after an abort or time limit, `execLiveKitScript` returns only when the script's process group has no member; the SIGKILL stays armed until then. After 10 s it gives up, answers not ok and says so.
- `phone-call-test.test.ts`: the new test; and the pid is read only once its whole line is written (the file exists before the line).

## Second commit: "uses the delay that was raised during a hold" (`phone-test-delay.test.ts`)
The test opened its connection with a 10 ms delay, so its handshake lasted 20 ms, and then started the hold. On a busy machine the handshake was already over, and the tool rightly does not start it again: 211 to 214 ms instead of at least 600 (7 of 40 runs under load; a 30 ms pause before the hold gives 212 ms every time). The tool is right; the test raced it.

The connection is now made during the hold, and the test pauses 50 ms on purpose before the raise. The timing is still held by two bounds (1,595 to 1,950 ms from the start of a 1 s hold). Faults in the tool that turn it red: handshake not started again (1,222 ms); a raise during a hold ignored (1,032 ms); handshake keeps the old delay (1,222 ms). After the fix: 0 failures in 60 runs under load, and 3 runs of the whole file without load.

## Checks
- The file 30 times under the same load: 0 failures (one run 7 s in the middle, 8.5 s at most; its jest wrapper allows 30 s).
- Neighbours, 5 times each under load: `phone-test-gaps`, `phone-test-cleanup` 0 failures. `phone-test-delay` 1 of 5, the test of the second commit.
- `__tests__/phoneCallTest.test.ts`, typecheck (mobile and `scripts`), lint on `scripts`: pass.
- No LiveKit, phone or emulator was started.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
