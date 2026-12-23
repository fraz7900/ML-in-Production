## T-039 S4.2b: what the phone test screen reports to the computer

Stacked on S4.2a (`agent/T-039-s4-2a-harness-call`). Development screen only; nothing under `src/`, `packages/shared/**` or the server changes, and no package is added.

### What is in it
- `dev/harnessStats.ts` reads the transport of sending and receiving (`proto`, `port`), bytes summed over all candidate pairs, received audio energy, and the microphone as the app knows it. What cannot be read is `null`; each read has its own 2 s limit and never disturbs the call.
- `dev/harnessLine.ts` writes the locked `YHARNESS1` line, version 1. It is the only file in `dev/` that logs (`privacy.test.ts` has the rule). A value that does not fit is never written.
- `dev/harnessReport.ts` decides when: each change of phase, each tap before it acts, a reading every 5 s while connected and one at the end. The timer ends with the call.

### The end reading
The reading at the end is taken after the room has closed, so its transport and byte fields are expected to be `null`. That is honest, not a fault of the call: **the last full reading is then up to 5 s before the end.** This has not been seen on a phone.

### Checks
- Typecheck and lint pass; the full mobile suite passes (165 suites, 2218 tests, 10 todo).
- The scripts typecheck and the two-client pairing script pass; `bash scripts/check.sh` passes (83 passed, 1 skipped).
- Four deliberate breaks each make a test fail: a tap line after the act, an extra field on a line, a word outside the list, a timer that goes on after the end.

### Not tested yet
- the app in the background
- the lines written from `CallHarness.tsx` and `HarnessCall.tsx` (start, pairing steps, "call" and "hear" taps)
- the kept room and microphone track in `harnessNative.ts`

### Not in this slice
Stopping the pairing at once on a refusal that cannot get better, and tests of the status line, Try again and `AppRoot`, follow in S4.2c.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
