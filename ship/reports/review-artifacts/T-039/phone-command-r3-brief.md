# The phone test command as a whole: THIRD and last round, after the narrow pass S4.4h (D-437)

One command on the computer starts LiveKit in Docker, our backend, the app's development server and the app on two Android phones that hang on USB; `--stop` brings everything back. After this round, one run with the real Docker and the phone screens, a person uses it with their own two phones. This is an ordinary quality review of our own development tool.

- **Head `6dc1b45e`** (`agent/T-039-s4-4h-last-pass`), checked out in your folder without a branch; packages installed, shared code built. **Your object is `15400159..6dc1b45e`**, above all the last pass `65d3780e..6dc1b45e` (355 lines added, 240 of them tests).
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-039/phone-command-astra-brief.md`: its lower part (from "The phone test command as a whole") describes the tool, the texts, what is settled, what to judge and ALL RULES; they hold for you, only head, IDs and paths differ. `s4-4h-brief.md` (what the last pass had to do, as five rules), `pr-t039-s4-4h-body.md` (what it says it did), D-437 in `ship/decisions.md`. Findings of round 2: `data/reviews/phone-command-astra-r2.json` (905, 911, 1181 to 1184) and `phone-command-opus-r2.json` (1161 to 1165), with their scripts in `phone-command-astra-r2/` and `phone-command-opus-r2/`.

## Judge, in this order
1. **Is each of 905, 911, 1161 to 1165 and 1181 to 1184 closed,** tried by yourself, in its wider form (the rule, not only the one case)?
2. **What did the last pass break or leave half done?** The new gate before each beginning; the note that goes back to what the file says; the clean-up of the app, registered later than before; the port list read anew before each removal; steps whose time is up. Think of the moment between the gate and the act, of a command already on its way, and of the run after such a run.
3. **The whole tool as a person uses it,** as a sample: first start, second start, after a crash, after a restart of the computer, `--stop`. Can the person always get out with what the screen says?
4. **The doubles:** where is a double still kinder than the real adb, Android shell, Docker or Metro?
5. **A list for the first real run:** what must be watched with the real Docker, and what with the first real phone, in which order. This list is wanted from you also if you find nothing.

Known and coming next, not findings: F-T-039-1041 to 1045; `toybox nc` and `/system/bin/sh` have not run on a real phone; step 7 (watching and measuring) comes later.

After this round an open MAJOR goes to the user as a question. Judge neither harder nor softer because of it; a rare overlap that costs the person only a repeat is MINOR, something that touches what is not ours, stays behind unsaid, or leaves the person stuck is MAJOR (with a reproduction).
