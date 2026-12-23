## T-039 S4.4d2-a2: the recording (D-450)

Branch `agent/T-039-s4-4d2-a2-recording` on a1. Commit `d6b8d020`, 475 changed lines. Its outside world (adb, database, disk, clock) is handed in, so it is tested whole against stand-ins on virtual time. Nothing calls it yet; a3 does.

`phone-recorder.ts`, until Ctrl-C, both phones side by side:
- the log from the launch of the app on; after a break from the last line that came;
- `dumpsys audio`, the next 0.2 s after the last came back, never two at once for one phone;
- the phone's clock: the best of 5 answers at the start, then the best of 3 every 10 s;
- the port mappings every 10 s: if gone, "press Ctrl-C and start again", once;
- the run's database every 2 s, read only; if it cannot be read, "not asked" with the reason;
- the file every 2 s, "not finished" until the end. A failed write is said once and recording goes on.

After Ctrl-C nothing begins; running commands are waited for, so there is no extra 15 s. The record says "ended by hand". On Android 10 and 11 the person is told at the start that the phone cannot be judged for the earpiece.

**Limits.** A log that cannot be read (no user id, no clock) is said in the record only; the line "both phones ready" of part b should say it. Lost mappings are not rebuilt and are found within 10 s.

**Checks** on this commit: type check of the scripts, lint, 291 script tests: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
