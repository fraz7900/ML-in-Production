## T-039 S4.4d2-a3: step 7 records (D-450)

Branch `agent/T-039-s4-4d2-a3-step7` on a2. Commit `58ab1a6b`, 164 changed lines. The only part that touches the real computer.

- `phone-record-io.ts`: the following `adb logcat` in its own process group, ended and waited for; a read-only client for the run's own database; commit and folder `data/phone-runs/`.
- `phone-call-test*.ts`: step 7 calls the recorder; the moment each app is launched is noted (no new adb command); `dumpsys` and the clock look are ended after 5 s.

The screen at step 7 now says "record the call ... (not measured yet)". The program still ends with "not measured" and exit code 2.

**Not tried:** no phone, real adb, Postgres or LiveKit has answered any of this. The log format and the commands are from Android's published source; the database queries are from the migrations. Whether real `adb logcat` ends or waits when the cable is out is not known; both are handled.

**Left over after `kill -9`, or a closed terminal:** the `adb logcat` processes live on, idle, until their next line (which then fails), the phone is unplugged or the adb server stops. `--stop` does not know them. They only read.

**Checks** on this commit: type check, lint, 294 script tests, jest phone files 26, `bash scripts/check.sh` (83 passed, 1 skipped): pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
