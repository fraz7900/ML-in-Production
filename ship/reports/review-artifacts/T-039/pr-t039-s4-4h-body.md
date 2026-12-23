## T-039 S4.4h: the last narrow pass of the phone test command (D-437)

Branch `agent/T-039-s4-4h-last-pass`, on top of `65d3780e`.

### What changes, as rules
1. **A run that is stopping, or cannot write its note, begins nothing.** Before the database, the backend process, Metro, each port mapping, the install, the force-stop and the app start, the command looks at Ctrl-C and writes the note, after the last wait. `withBackend` has one new option, `onProcessPlanned`, called directly before the server process is started.
2. **An intention is kept only when it was written.** If the write fails, database, port and app go back to what they were.
3. **What the run never did, it never undoes.** The app clean-up is registered directly before the first act on the app, not before the look at it.
4. **`--stop` reads the port list again before each removal.** If it cannot read, the port stays in the note.
5. **A clean-up step whose time is up sends no further command and writes nothing.** A command already on its way is not called back.

### What a person with a phone would see
- `am start` that exits 0 but prints a line starting with `Error` is now a failure, with a sentence about another build of the app.
- `pm list packages` asks for the current user (`--user current`; Android 14 source: the default is all users).
- The install has its own limit of 5 minutes, a line before it, and its own sentence when the time is up. Other calls keep 60 seconds.

### Changed older test
The exact command list in `phone-call-test.test.ts`: `pm list packages <pkg>` is now `pm list packages --user current <pkg>`.

### Checks
- `tsc` for the scripts, `npm run typecheck`, `npm run lint`, `eslint scripts`, jest `__tests__/phone` (21), `bash scripts/check.sh`: all pass.
- New `phone-test-gate.test.ts` (22 cases): each beginning with Ctrl-C and with an unwritable note; a late answer at each command of the clean-up; the launch and install answers.
- 30 deliberate breakages, each turns the tests red.
- The 24 endings and the 6 phone cases with stand-ins: as before.
- No phone, `adb`, Docker, Metro or LiveKit was used.

### Not covered
- Android 14 is the only version whose source was read for `--user current`. No real phone has answered any of this.
- An install that is slower than 5 minutes is ended, as before for other calls.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
