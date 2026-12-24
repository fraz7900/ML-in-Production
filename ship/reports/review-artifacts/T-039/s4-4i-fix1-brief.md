# T-039 S4.4i, fix pass 1 of the phone test command

First round of `e3c4583f`: Opus PASS with 7 MINOR (F-T-039-1441 to 1447), Astra FAIL (1322, 1341, 1342, 1344 not fixed in rare cases; new 1461, 1462 MAJOR, 1463, 1464 MINOR). Main checkout, read only: `data/reviews/s4-4i-opus-r1.json`, `s4-4i-astra-r1.json`; scripts in `ship/reports/review-artifacts/T-039/s4-4i-opus-r1/` and `s4-4i-astra-r1/`.

Branch: new `agent/T-039-s4-4i-fix1` from `e3c4583f`. The recorder's branches take it in afterwards.

## The simple idea for ownership (1341, 1344)
Unplugging a phone removes all its port mappings, and closing an app by hand always works. So the tool need not be clever: **what it cannot be SURE of, it does not touch, and tells the person what to do by hand.**
- A mapping has two states in the note: "planned" (written before) and "made" (written after adb said yes). Before a removal: "removing". `--stop` removes only what is "made" with the target it wrote. For "planned" or "removing" it does nothing and says: "Unplug phone 1 for a moment: that removes the ports." The same for the app: "closing" in the note means: say "close the app on phone 1 by hand", do not close it again.
- So a write that fails at any moment can never lead to something being removed or closed twice.

## The rest
1. **1342, 1322 (an everyday case):** closing the terminal window (SIGHUP) and SIGTERM do the same as Ctrl-C: tidy up to the end, also when nothing can be printed any more, in a run and in `--stop`; the lock is held until then. Test with a real process and a stand-in adb.
2. **1461, 1445:** the database operations of this command have a limit (about 10 s); after it the name stays in the note as "perhaps there" and the person is told; a plain refusal of `CREATE DATABASE` says the real cause. Other users of `withBackend` keep their defaults.
3. **1462, 1443:** what a person has to do by hand stays in the note until a later `--stop` has SEEN that it is done (app closed, port gone) or the person says so by unplugging; "Everything of that run is stopped." only if nothing is left. Otherwise the last line lists what is left.
4. **1463, 1442:** clean-up speaks: one line at its beginning and one for each phone; a phone that does not answer once is not asked ten more times (after the first timeout the rest for that phone is "by hand"). LiveKit and the backend are stopped first or at the same time, not after the phones.
5. **1464, 1444:** Metro's log file is named only if it was written in this run. **1441:** the start also gives the line that finds a lost run. **1447:** the missing space. **1446:** the two tests.

## Limits
- About 300 lines with tests; past 360 tell me at that moment. No new feature.
- Red first: the reviewers' cases for 1341, 1342, 1344, 1461, 1462.
- Run `phone-test-gaps` and `phone-test-more` in a clean environment and report them by name (the Opus reviewer could not finish them).
- Checks, commands, scratch, the user's phone test, one push, no pull request: as in `s4-4i-brief.md`. Text `data/pr-t039-s4-4i-fix1-body.md`.
- After it: a fresh Opus and a fresh Astra; then the dress rehearsal with the real Docker.
