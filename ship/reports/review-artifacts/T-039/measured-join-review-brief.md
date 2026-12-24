# T-039: the joined version for the measured phone call: was it joined rightly, and what must the judges check by hand?

Three parts of a phone test were joined: recorder and table (`7fe603b4`), command (`7849c020`), phone screens (`1a3f275c`). Head **`0e59cda3`** (`agent/T-039-measured-session`), checked out in your folder without a branch. A rehearsal with everything real except the phones went well. An ordinary quality review of the joining, plus one list.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `measured-session-brief.md` (what was asked), `measured-rehearsal/report.md` (what was seen, with the guide for the person). The author's six choices: (1) clean-up order of the command: the backend stops as soon as step 7 is over, then phones and Metro beside LiveKit; step 7 lies inside, so the record ends with the database up; (2) steps 4 to 6 use the recorder's adb wrapper around the command's tracked one; (3) step 7 is the recorder's; (4) the command's placeholder is gone, its stop signals and closed-terminal guard stay; (5) both sets of imports; (6) both environment values for Metro.

## Part 1: the joining
1. `git log --merges --remerge-diff` for the two merges: is every line of a conflict solved so that BOTH sides' behaviour holds? Above all: SIGHUP, SIGTERM and Ctrl-C while step 7 records; the note's `recording` beside planned / made / removing; what happens when the recorder throws; nothing is asked of the database after the backend has gone; the lock until the last adb command is back.
2. What Git does not show: a test or a sentence of one part that the other has made untrue.
3. The guide at the end of the report: is each step right for a person who knows nothing about code, does it fit what the screens and the command really say, and does a run made exactly by it pass every rule of `docs/phone-run-rules.md`? Limits: "I hear the other side" in the first minute and in the last minute before End; End on one phone; exactly two connected calls.
New findings F-T-039-1941 to 1960.

## Part 2: a list for the two judges
The user is being asked whether the first measured call is made with the tools as they are (D-462). Open serious points: 1341, 1344, 1761 to 1763 (`data/reviews/s4-4i-astra-r2.json`), 1681 to 1684 (`s4-4d2-whole-astra-r1.json`), 1542, 1802 (`s4-2f-astra-r2.json`); the smaller ones in the same files and in `s4-4d2-table-opus-r5.json`. Write `known-gaps-for-judges.md`, at most one and a half pages, in simple words:
- first the points that can make a bad call LOOK good (1681 to 1684 and any other): for each one what to look at by hand in the record file or with `--show`, with the exact field names, and when the answer is NOT KNOWN;
- then the points that can spoil a run without hiding it (what the person or the judge then sees);
- then what does not matter for judging.
Try each hand check on a record that has the fault (the reviewers' records and scripts are in `s4-4d2-whole-astra-r1/`), and on a good one.

## Rules
Severity and classes as in `docs/review-protocol.md`; "status": open; "decision" stays null. Change no file in place; your files only in `data/<name>` at the root of your folder. One worker, single files. No phone, no real `adb`, Docker, LiveKit or Metro. Never touch the folders `t-039-201-review-opus` and `t-039-s4-3-computer`, their processes or ports: the user may use them at any time. Files with the write tool, no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Finish with a short message: verdict, findings by ID, the list's file, what you did not verify.
