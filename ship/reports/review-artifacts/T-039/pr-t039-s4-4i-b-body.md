T-039 S4.4i (B): what a person sees, points 7 to 9

On top of `agent/T-039-s4-4i-open-points` (`88d1a8ee`). Head `e3c4583f`.

## What changed
| Point | Findings | Change | Test (`what a person sees`) |
|---|---|---|---|
| 7 | rehearsal | A line while LiveKit starts; "Ready. Now tap Start ..." before "(not measured yet)"; a last line after a run and after `--stop` | `says that LiveKit is starting ...`; `ends with what is left ...`; `--stop ends with the app to close by hand ...` |
| 8 | 1323 | Ctrl-C during an install says it waits, at most 5 minutes | `1323: ...` |
| 8 | 1347 | Only "address in use" means another run; other lock failures name their code | `1347: ...` |
| 8 | 1348 | Before the advice to uninstall: the app's data is lost, look first | `1348: ...` |
| 8 | 1324 | Up to Android 10 the package list is asked without `--user` | `1324: ...` |
| 9 | rehearsal | Metro's filtered last lines are written at every stop; `EXPO_UNSTABLE_BONJOUR=0` | `9: Metro does not announce itself ...` |

## Screen text, changed or new
- Step 7: "... waiting for Ctrl-C (not measured yet)" is now "Ready. Now tap Start on both phones." (one phone: "on the phone"), then "Step 7: watch and measure ... (not measured yet). Press Ctrl-C to stop everything."
- "Step 8: stop Metro ... done" now adds "(its last lines, for you only: data/phone-test-metro.log)".
- "Another build ... may be installed: uninstall it ..." now asks to look at the app first and says that uninstalling deletes its data.
- New: "Starting LiveKit in Docker; this can take a while ...", "Everything this run started is stopped.", "Everything of that run is stopped." (with "Still to do: ..." if something is by hand), "Not everything is stopped: what is left is named above.", "Nothing was started, so nothing is left.", the install sentence, "Refused: the lock ... could not be taken (CODE) ...".

## Sources
- `EXPO_UNSTABLE_BONJOUR` (installed `@expo/cli` 58.1.26): `utils/env.js` reads it, only `start/server/Bonjour.js` uses it, and "0" evaluates to false.
- Android 10 `runListPackages` passes `--user current` on as -2 (AOSP `android10-release`). What `getInstalledPackages` then does with -2 was not read. Android 9 and older were not read and are treated the same.

## Dependency report
None.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
