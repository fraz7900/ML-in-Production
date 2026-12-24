# T-039 S4.4d2: the recorder made simpler (D-457, 9a): review of the change

Two real Android phones call each other for five minutes; the computer records what happens, each thing with its time; two readers judge the run from the record (D-450). Three rounds found rare cases in which a time was narrow and WRONG, all after a phone's clock was set or the computer slept in the middle of a run. **The user decided: such a run does not count and is repeated.** An ordinary quality review of a development tool.

- **Object: `5cc53cd3..92ee6dab`** (branch `agent/T-039-s4-4d2-simple`), +323 -140, half of it tests. What was in `5cc53cd3` has been reviewed; it is under review again only where this change touches it.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4d2-fix3-brief.md` part A (what was asked; its ruling on set clocks is settled), `pr-t039-s4-4d2-simple-body.md` (what was done, limits), `s4-4d2-review-brief.md` (sections "Judge A" and "Judge B" for the background; ALL ITS RULES hold for you, only object and IDs differ); D-450, D-455, D-457; `data/reviews/s4-4d2-astra-r1.json`, `s4-4d2-opus-r3.json`; reproductions in `s4-4d2-astra-r1/`, `s4-4d2-opus-r3/`.

## Judge
1. **1601 to 1611, 1704, 1721 to 1723: fixed, or gone with the decision?** Each with its status. Where an old case expected a right time in a disturbed run, "disturbed and no time" is now right.
2. **Undisturbed runs: is a time ever narrower than the truth?** Random clock worlds of your own: drift up to 500 millionths, slow and uneven answers, late lines, cable gaps, a new start of the app. This is the worst fault here.
3. **Disturbed runs: are they always noticed, and never by mistake?** A set of 0.2, 1, 3 s, forward and back, at every moment, also near Ctrl-C and while the cable is out; the computer that sleeps during a dump. The other way: does an ordinary long run on a busy computer (event loop late by a second, small corrections of the computer's clock in WSL) end as "does not count" without need? That would waste the user's time.
4. **Nothing of a disturbed run can be compared with a limit** in the record or in the hint; the person is told at once, in true and simple words.
5. The one database statement against a real schema of your own on the local test Postgres (`isolatedDatabase`): no call, one, several, a block in either direction, no ids in the record; read only.
6. The single repairs: a rejected line's text nowhere; the note that cannot be written; the partial file; the time from which the log is read again.
7. Do the tests notice the faults (a few breakages of your own)?

- "status": open, fixed, not-fixed, regressed; "decision" stays null. One worker, single files, about a minute per run. Your files only in `data/<name>` at the ROOT of your folder, nothing in `/tmp`; the files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it.
- Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
