T-039: the unsteady "kills child group of execLiveKitScript on abort" test (F-T-039-886, 887)

## What this brings for users
Nothing. It is about the phone test tool and its test.

## Cause
A background child in a bash script ignores SIGINT. On abort the tool waited for the pipes to close; the child got SIGKILL after 2 s, and its pipes closed before it was gone from the process table (seen still running or not yet collected). The test looked at once and sometimes found it. With 48 busy threads on 16 cores: 5 failures in 30 runs.

The same code had a real fault: a child that ignores SIGINT and holds no pipe (output sent elsewhere) let the tool return at once, cancel the SIGKILL, and leave the child running. A new test shows that on every run, without load. Today's `phone-test-livekit.sh` starts no background child, so nothing is known to have outlived a real run.

## Fix
- `phone-test-servers.ts`: after an abort or time limit, `execLiveKitScript` returns only when the script's process group has no member; the SIGKILL stays armed until then. After 10 s it gives up, answers not ok and says so.
- `phone-call-test.test.ts`: the new test; and the pid is read only once its whole line is written (the file exists before the line).

## Checks
- The file 30 times under the same load: 0 failures (one run 7 s in the middle, 8.5 s at most; its jest wrapper allows 30 s).
- Neighbours, 5 times each under load: `phone-test-gaps`, `phone-test-cleanup` 0 failures. `phone-test-delay` 1 of 5: "uses the delay that was raised during a hold" measured a time outside its range. That file and its tool are not touched here.
- `__tests__/phoneCallTest.test.ts`, typecheck (mobile and `scripts`), lint on `scripts`: pass.
- No LiveKit, phone or emulator was started.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
