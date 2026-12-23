## T-039 S4.2d: the tests that were missing, and a refusal that stays

Stacked on S4.2c (`agent/T-039-s4-2c-fixes`). Development screen only: nothing under `src/`, `packages/shared/**` or the server changes, and no package is added.

### One change of behaviour
A refusal by the server (403, 404 or 409; not `not_warmed_up`) that comes twice in a row stops the pairing with its own sentence and the next step, instead of being tried for five minutes. A single one is tried again, because the two phones can cross each other.

### Tests (F-T-039-1125, 1064, points 5 and "not tested yet" of S4.2b)
- Pairing starts, shows its step and stop words, Try again starts it anew, the call part is shown and gets the friendship, and the lines of those steps are written.
- Call and "I hear the other side" call through, each with its line first; the box for a failed block and the refusal sentence are there.
- The Android parts are the real ones and the sound libraries are loaded before the first call.
- `AppRoot` shows the screens it is given.
- The search pause (3 s), its filter, and one message only.
- The hook shim can rerun effects when their dependencies change (opt-in; the other tests behave as before).

### Still not tested
- the app in the background (for the list for the real phones)
- the kept room and microphone track in `harnessNative.ts`
- the "start" tap and its phase line are not checked from the Start button

### Checks
Typecheck and lint pass; the full mobile suite passes (166 suites, 2244 tests, 10 todo); the scripts typecheck, the two-client pairing script and `bash scripts/check.sh` pass. Breaks of the Call button, the Android parts, the start of pairing, the friendship hand-over and the search pause each make a test fail.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
