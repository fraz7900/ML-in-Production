# T-039 S4.4a: the last gaps of the phone test command

- `--stop` waits for a LiveKit start that is still running, and is never "done" while it runs.
- Only the LiveKit that this run began is stopped (owner token and owner file). `stop` by hand is unchanged; `start` by hand now removes the owner file.
- A second run from the same folder is refused and changes nothing. The guard counts for one folder; a second folder is caught by LiveKit's "already running" and the ports.
- Each failure names its step and the next step; leftovers on a phone name unplugging as a way out; one failed write of the note no longer blocks the next run.

## Not covered by tests yet (own slice, tests only)
From F-T-039-927: adb not in its own group; the time limit of adb does not end the call; start time not compared before SIGKILL; `--stop` does not name a failed force-stop, a failed removal, an unreadable list or a silent adb; exit code 3 leaves LiveKit in the note; a failed note write does not stop step 2 (now covered); mapped ports are not noted; the opened app is not noted; Metro's number is not noted early; Metro's log is not written on failure; a fingerprint without the salt; a fingerprint from which the serial can be read back; the crash table writes its notes by hand.

From F-T-039-894: `say()` no longer filters; a mapping is removed after a refused add without looking whether it is ours.

Also without a test: the longer time limit of an owner stop (180 s); the second try to save the list of leftovers.

## Follows
The text filter (F-T-039-726, 746) is its own slice after this one.

## Note
`scripts/phone-call-test.ts` is nearly full (444 of 450 lines): the next slice that changes it splits it first.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
