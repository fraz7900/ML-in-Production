## T-039 S4.4f, part A: the phone test against `adb` and Android as they are

Development tooling for the two-phone test. First a commit that only moves steps 5 and 6 into `scripts/phone-test-steps.ts`.

The older doubles of `adb` accepted what a phone would not. `scripts/phone-adb-double.ts` now reads `adb shell` as the phone does: the arguments are joined with spaces and read by a real `/bin/sh`, where the phone's commands are stand-ins. The doubles of the older tests use it.

- F-T-039-901: the launch link is one quoted word, so `&` no longer cuts the command. Every other `adb shell` call passes the same double.
- F-T-039-906: the app is installed only after `pm list packages` answered well without our whole line. Any other answer stops the step.
- F-T-039-908: only the phone's side of a port mapping counts; the advice names no serial.
- F-T-039-909: each phone's clock is compared with the computer's time around that question; an answer slower than 5 s is said as slow.
- F-T-039-913: without `curl` on the phone, `/health` is asked with `toybox nc`. Android 12 to 16 build `nc` into toybox (`platform/external/toybox`, `Android.bp` of android12-release to android16-release; also `printf` and `sleep`).

### Limits
- No real phone yet: `toybox nc` is a fact of the source, its talk with the backend through `adb reverse` is not tried.
- The double does not imitate the phone's shell beyond splitting words and commands (Android uses mksh).

### Checks
Scripts type check, `npm run typecheck`, `npm run lint`, the script tests, the phone tests in `apps/mobile`, `bash scripts/check.sh`. 13 protections taken out one at a time in a copy: each turns a test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
