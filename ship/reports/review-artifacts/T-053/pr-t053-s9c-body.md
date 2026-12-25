## S9c: one screen for every call (branch `agent/T-053-s9c-call-layout`, on top of S9b)

### What looks different
A friend's call now looks like a practice call:
- **"End call", "Accept" and "Decline" stand at the lower edge of the screen**, no longer under the status line.
- The name, the status, "Report" and "Block" and the report form lie above them and scroll.
- An open keyboard closes when a call's screen comes.

### What this brings for users
- The report form on a call has room at the largest type and with the keyboard up, and the buttons of the call stay in sight, one tap away.
- The room around the screen stays when no keyboard is up.

### Changes
- `CallOverlay` has one layout for both kinds of call. The panel no longer needs a scrolling part of its own.
- Why older tests changed: they held the friend's call screen to its old, not scrolling form, in which the field did not fit.
  - `t041-s7-p11`: "is as before for a friend's call" now expects the same layout as for a practice call.
  - `t033-s3e`: the box for failed requests is the last thing in the scrolling part, and the buttons follow that part.
  - `callPeerAbsence`: the status line is looked for inside the scrolling part; it must still be a live region.
  - `reportWords`: the test of the panel's own scrolling is replaced by tests of the one layout.

### Tests and faults
- 6 faults put into the layout and the keyboard rule, each caught by a test.

### Results
- Type check and lint clean, `scripts/check.sh` passes.
- Full app run, once: 3168 passed, 2 failed, 10 todo. The two were a test that still expected the old layout (`callPeerAbsence`) and a mistake in a new test; both were put right and their files run again. After that only tests changed. The full run was not repeated.

### Limits
- Room at large type and with the keyboard follows from how the screen is built; it was not seen on a phone.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
