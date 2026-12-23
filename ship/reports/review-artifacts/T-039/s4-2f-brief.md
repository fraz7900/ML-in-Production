# T-039 S4.2f: the phone screens, the open points before the MEASURED test (D-446)

The app's test screen (`projects/yaarian/apps/mobile/dev/`) lets two phones find each other and call. The user tries it by ear with the version `81efe59c` right now. Before the later, measured test the open points are repaired. The last reviews: Opus PASS with 6 MINOR, Astra FAIL.

- **Base:** new branch `agent/T-039-s4-2f-open-points` from `81efe59c`, in the folder named in the message. **Never touch the folder `t-039-201-review-opus`:** the user uses it.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `data/reviews/phone-screens-astra-r3.json` (1141, 1144, 1241/1261, 1381 to 1388) and `phone-screens-opus-r3.json` (1361 to 1366); their tests in `ship/reports/review-artifacts/T-039/phone-screens-astra-r3/` (README first) and `phone-screens-opus-r3/`; there also `s4-2e-brief.md`, `pr-t039-s4-2e-body.md`, `t039-s4-line-format.md`, `phone-session-guide.md`; D-435, D-438, D-439, D-446.

## The rule behind most points
**The test screen may watch the call, never stand in its way.** Whatever fails in the watching (a line, a reading, a count), the person's tap reaches the app's own controller first and always.

1. **1381, 1382:** End, Block and Accept reach the real controller even if writing the line throws; no error of the report leaves the report; what was counted before a Block is given back whatever happens (`finally`).
2. **1141, 1144, 1241/1261, 1387: what belongs to the session lives with the session,** not with the screen: a Block on its way or done, the one consent read, the number of the call, the clock, "I hear". A screen that is built anew during a call goes on where the old one was; a screen that is gone starts nothing more, and its read is cancelled. A Block that answers after its 30 s still counts.
3. **1383, 1364: the words follow what is known:** while a Block is on its way "Blocking…"; the good-end sentence only when the server has confirmed it; after a failed Block that this is not known, with what to do.
4. **1366:** if the app goes to the background and its screen is taken away, the call ends at once and not after a timer that Android has stopped. Read first what React Native really tells the app there; if it cannot be done safely in `dev/`, say so.
5. **1365, 1388:** tests in the order in which the real screen puts its parts together (`HarnessCall` mounted, the app's own controller): both phones' lines compared for all six calls and the Block; "room closed first" and "event first"; the eleven breakages of Opus.
6. **1361 to 1363, 1384 to 1386** are already in the guide for the person. Compare the guide with your new words and send me the lines that must change; do not edit it.

## Limits
- About 330 lines with tests. **At 380 tell me at that moment.** Nothing in `src/`, `packages/shared/**` or the server without asking; the line format is locked.
- Checks: single test files while you build, the full mobile suite once at the end, typecheck, lint, the scripts typecheck, `bash scripts/check.sh`. WIP commits local, push once, no pull request; text `data/pr-t039-s4-2f-body.md`.
- No phone, `adb`, Gradle, Docker or Metro.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command is reported with its code, never worked around; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`. No fetch, no install. Nobody pushes to `main`, force-pushes or deletes a branch.
- First your plan in at most ten lines, above all for point 2 (where the session's state lives); then STOP until I answer.
- Finish with: head, lines, each point and the test that shows it, breakages, results, open points.
