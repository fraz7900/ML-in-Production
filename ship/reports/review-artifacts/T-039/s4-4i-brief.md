# T-039 S4.4i: the phone test command, the open points before the MEASURED test (D-446)

One command on the computer starts LiveKit in Docker, our backend, Metro and the app on two Android phones on USB; `--stop` brings everything back. The user tries it by ear with the version `6dc1b45e` right now. Before the later, measured test the open points are repaired. The last reviews: Opus PASS with 4 MINOR, Astra FAIL with rare overlaps. A dress rehearsal with everything real but the phones was good.

- **Base:** new branch `agent/T-039-s4-4i-open-points` from `6dc1b45e`, in the folder named in the message. **Never touch the folder `t-039-201-review-opus`:** the user uses it.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `data/reviews/phone-command-astra-r3.json` (905, 911, 1341 to 1348) and `phone-command-opus-r3.json` (1321 to 1324); their scripts in `ship/reports/review-artifacts/T-039/phone-command-astra-r3/` and `phone-command-opus-r3/`; there also `s4-4h-brief.md` (the five rules of the last pass), `rehearsal/report.md` (what a person sees) with the stand-in `rehearsal/bin/adb`, `s4-3-brief.md`; D-437, D-445, D-446 in `ship/decisions.md`.

## A. The rules, completed
1. **Nothing begins after the last wait without a look** (905, 911, 1321): the gate also directly before `CREATE DATABASE`, after the connection stands. The test's double gets that wait.
2. **An uncertain outcome keeps its name** (1345): if the answer to `CREATE DATABASE` is lost, the note keeps the planned name, and the screen and `--stop` treat it as perhaps there.
3. **"Refused" is not "uncertain"** (1341): if adb says that the port is already taken, the mapping is not ours and is never removed by us.
4. **`--stop` acts only when it can write down what it did** (1344): it tries the note first; if it cannot be written, it stops with a sentence before it changes anything.
5. **One phone belongs to one run** (1343, 1342, 1322): the smallest thing that works, for example one lock for all folders of this computer (the LiveKit script already has one in `/tmp`), held until every adb command that was sent has come back. An old note of another folder must not close a newer run. If you find that this costs more than about 80 lines, tell me before you build it.
6. **A warning is shown whatever the exit code** (1346): the line about a token in a saved log comes also when stopping Docker fails.

## B. What a person sees
7. After step 1: a line that LiveKit is starting. At step 7: **"Ready. Now tap Start on both phones."** first, then "(not measured yet)". After Ctrl-C and after `--stop`, a last line that everything is stopped, or what is left.
8. 1323: Ctrl-C during an install says that it waits for the install, and how long at most. 1347: only "address in use" is "another run"; any other failure of the lock says what it is. 1348: before the advice to uninstall, say that the app's data on the phone is lost, and let the person check first. 1324 (Android 10, `--user current`): read the source once; if it is so, take the plain list there.
9. Metro: its last lines are kept in the log file also when the app fails while running, filtered as today; `EXPO_UNSTABLE_BONJOUR=0` for its process, so that it does not announce itself in the network (check in the installed version that it does that, and that nothing else changes).

## Tests
Red first: the reviewers' scripts for each point (copies, adapted), then a table: each beginning of a thing × Ctrl-C and an unwritable note directly before it, now with every wait of the real order (Opus's `sweep.mjs` shows how). The old cases of all rounds stay green; changed expectations of screen text are listed.

## Limits
- About 330 lines with tests. **At 380 tell me at that moment**; part B is then its own branch on top. No change in the app, the backend or `packages/shared/**`; `e2e-backend.ts` only for points 1 and 2.
- No phone, no real `adb`, Docker, LiveKit or Metro is started (the check of point 9 is by reading and a test of the environment that the process gets).
- Checks: the script tests, jest for the phone files, typecheck, lint, `bash scripts/check.sh`. WIP commits local, push once, no pull request; text `data/pr-t039-s4-4i-body.md`.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command is reported with its code, never worked around; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`. No fetch, no install. Nobody pushes to `main`, force-pushes or deletes a branch.
- First your plan in at most ten lines, above all for point 5; then STOP until I answer.
- Finish with: head, lines, each point and the test that shows it, breakages, results, open points.
