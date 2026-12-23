# T-039 S4.4i: the repairs of the phone test command before the MEASURED test (D-446): first review

One command on the computer starts LiveKit in Docker, our backend, Metro and the app on two Android phones on USB; `--stop` brings everything back. The user tries the version before this one by ear right now. Before the later, measured test its open points were repaired. An ordinary quality review of our own development tool.

- **Head `e3c4583f`** (`agent/T-039-s4-4i-b-words`), checked out in your folder without a branch; packages installed, shared code built. **One object, one result: `6dc1b45e..e3c4583f`**: part a `..88d1a8ee` (484 lines, 273 of them tests) and part b on top (165 lines). The size is accepted.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4i-brief.md` (what was asked), `pr-t039-s4-4i-body.md` and `pr-t039-s4-4i-b-body.md` (what was done, every changed line of the screen), `phone-command-r3-brief.md` and the lower part of `phone-command-astra-brief.md` (what the tool is for, what is settled, and ALL RULES: they hold for you, only head, IDs and paths differ), `rehearsal/report.md` with the stand-in `rehearsal/bin/adb` (what a person sees with everything real but the phones). Findings of the last round: `data/reviews/phone-command-astra-r3.json` (905, 911, 1341 to 1348) and `phone-command-opus-r3.json` (1321 to 1324), scripts in `phone-command-astra-r3/` and `phone-command-opus-r3/`.

## Judge, in this order
1. **Is each named finding closed,** tried by yourself, in its wider form?
2. **One lock for the whole computer, held until every adb command has come back:** can it keep a person out for ever or for minutes without a word; does every way of ending let it go (Ctrl-C, twice, crash, closed terminal, `kill -9`, an adb that never answers); does `--stop` still work after each; two runs or a run and a `--stop` at the same moment.
3. **`--stop` writes first, then acts:** every failed write at every place: what is done, what is said, what does the next `--stop` do? The author names one repeated act: is it harmless in every case (app closed again, port removed again, database, container)?
4. **Nothing begins after a wait without a look:** the author's table against the real order of the waits, `withBackend` included. Did the change in `e2e-backend.ts` alter anything for its other users?
5. **What a person sees,** from the first line to the last, in the first run, the second, after a crash, with a wrong cable: is every sentence true, does it come at the right moment, does it say the next step? Metro's log while the app runs: filtered as before, never a serial, token, home path or address beyond 127.0.0.1?
6. **What did the change break?** The old cases of all rounds.
7. **A list for the next dress rehearsal** with the real Docker and the stand-in `adb`: what must be looked at because of this change?

Known, not findings: the limits named in the text (an old version locks per folder; a late command after `kill -9` or a timeout of adb; a crashed newer run holds no lock); F-T-039-1041 to 1045; nothing has run on a real phone.

- "decision" stays null in the result. Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and is reported with its code; nobody uses `dcg allow-once`.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): your runs use lock names, note paths and ports of their own, never the real ones; start no phone, `adb`, Docker, Metro or LiveKit; touch none of its processes.
- Finish with a short message: verdict, findings by ID, what you ran, what you did not verify, and whether you would let a person use it for the measured test after a rehearsal.
