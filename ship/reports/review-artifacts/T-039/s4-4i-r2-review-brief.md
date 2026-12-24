# T-039 S4.4i after fix pass 1: second look at the phone test command

One command on the computer starts LiveKit in Docker, our backend, Metro and the app on two Android phones on USB; `--stop` brings everything back. An ordinary quality review of our own development tool. First round of `e3c4583f`: Opus PASS with 7 MINOR (F-T-039-1441 to 1447), Astra FAIL (1322, 1341, 1342, 1344 not fixed in rare cases; new 1461 to 1464). One fix pass followed.

- **Object: `e3c4583f..7849c020`** (branch `agent/T-039-s4-4i-fix1`), +638 -146, about half tests. The size was accepted while it was built.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4i-fix1-brief.md` (what was asked, with the simple idea for ownership), `pr-t039-s4-4i-fix1-body.md` (what was done, limits), `s4-4i-review-brief.md` (the first round: its section "Judge" and ALL ITS RULES hold for you, only object and IDs differ), `rehearsal/report.md`. Findings: `data/reviews/s4-4i-opus-r1.json`, `s4-4i-astra-r1.json`; scripts in `s4-4i-opus-r1/` and `s4-4i-astra-r1/`.

## Judge, in this order
1. **1322, 1341, 1342, 1344, 1441 to 1447, 1461 to 1464: fixed?** Each again with its status, tried by yourself, also in the neighbour case.
2. **The rule "what it is not sure of it does not touch":** is there still an order of failed write, crash, `kill -9`, late answer of adb or second start in which something is removed, closed or dropped that belongs to another run, or twice? The text names one case (the note cannot be written during the whole clean-up of a run, which still says `made`): how likely is it, what would a person lose, is it MINOR or more?
3. **The other side of that rule: is a person now left alone too often?** Go through the everyday cases (Ctrl-C, terminal window closed, cable out, phone locked, crash, start again): in which of them must they do something by hand, is each sentence true, and does it say the next step? A tool that always asks for handwork after an ordinary end would be a MAJOR.
4. **Closed terminal, SIGTERM:** with real processes behind `tsx` and the stand-in adb: clean-up to the end, lock held until then, no process left, nothing hangs for ever.
5. **Older tests with a changed expectation** (three, named in the text): was the old expectation wrong, or has a protection been lost?
6. **The database limit of 10 s:** `withBackend` for its other users unchanged; a `CREATE` that finishes late; is what is said about the leftover true?
7. **A list for the dress rehearsal** with the real Docker and the stand-in `adb`: what must be looked at because of this change?

- "status": open, fixed, not-fixed, regressed; "decision" stays null. The computer is busy: single test files, one worker, no full suite. Your files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, lock files, ports or the adb server; your runs use lock names, note paths and ports of their own.
- Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let a person use it for the measured test after a rehearsal.
