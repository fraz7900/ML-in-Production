T-039 S4.4i fix 1: the phone test command after review round 1 (F-T-039-1341, 1342, 1344, 1441 to 1447, 1461 to 1464)

Base `e3c4583f`. Head `7849c020`. Branch `agent/T-039-s4-4i-fix1`. Only files under `projects/yaarian/scripts/`.

## Size
638 lines added, 146 removed; without whitespace 587 and 95 (one block of `phone-call-test.ts` moved out by one level). About half is tests. **This is past the 360 of the brief**; the orchestrator was told when it happened.

## What changed (tests are in `phone-test-gate.test.ts`)
| Findings | Change | Test |
|---|---|---|
| 1341, 1344 | The note says per port `planned` / `made` / `removing`, per app `planned` / `made` / `closing`. Only `made` is removed or closed. Otherwise it only looks (`reverse --list`, `pidof`) and says what to do by hand. No state counts as not sure | `1341: ...` (two), `1344: ...` (three), `what the phone said yes to ...`, `a note that does not say what was made ...` |
| 1342, 1322 | SIGHUP and SIGTERM do what Ctrl-C does, in a run and for the whole of `--stop`; a dead stdout or stderr is ignored | four real processes: `SIGHUP`/`SIGTERM` in `run`/`stop` |
| 1461 | 10 s for each Postgres operation of this command (run and `--stop`); after it the name stays in the note | `1461: ...` (three) |
| 1445 | An error with a Postgres code (not class 08 or 57P0x) to `CREATE` is a refusal: the code is shown, no leftover | `1445: ...` (three codes) |
| 1462, 1443 | What is left for the person stays in the note until a later `--stop` sees it done. The last line of `--stop` lists what is left, also when the note cannot be written | `1462: ...`, `1344: ...` |
| 1463, 1442 | Clean-up says when it begins and names each phone; a phone that does not answer is not asked again; the backend stops first, LiveKit beside the phones | `1463: ...` (two) |
| 1464, 1444 | Metro's file is named only if this run wrote it | `1464: ...`, `9: ...` |
| 1441, 1447, 1446 | Every refusal of a second run gives the `pgrep` line; the space; the two tests | `1446/1447/1441: ...`, `1341: ... LiveKit does not stop` |

`withBackend` has a new option `dbTimeoutMs`; without it (the other users) nothing has a limit, as before.

## Changed expectations of older tests
1. Hand-made notes now say `made` (gate `leftBehind` and 1181, recovery 904, more `stopOver`, gaps "not ready", call test 883/884 and the crash table). Without it `--stop` leaves those to the person.
2. Call test "stops in reverse order": the backend now stops before the phones and Metro (brief point 4).
3. Gate "ends with what is left": the last `--stop` exits 0 only after the person has closed the app; `--stop` no longer closes it a second time.

## Screen text, new or changed
- "Cleaning up the phones: closing the app, removing its port mappings. Unplugging a phone ends its part.", "Cleaning up phone N ...", "Phone N does not answer, so the rest on it is by hand: ...".
- `--stop`: "close the app on phone N by hand (...)", "Unplug phone N for a moment: that removes the ports ...", "phone N is connected but not ready: ...", "Phone N is not connected; ...", "--stop goes on and ends by itself; ...".
- Last line: "Not everything is stopped. Left: ..." (`--stop`), "... Not done: ..." (run).
- "Postgres refused to make the test database (code X); ...", "Its log could not be written (check data/)", "its last lines could not be written; ...".
- "... did not show the last of these as done; the next --stop only looks, and does not do it again."

## Results
- Script tests: call 20, gate 70, cleanup 8, recovery 9, before-phones 6, real-shell 7, **phone-test-gaps 21, phone-test-more 13** (both with no `PHONE_TEST_*` set): all pass.
- jest `phoneCallTest`, `phoneTestCleanup`, `phoneTestLiveKit`: 21 pass. `npm run typecheck`, `npm run lint`, `tsc -p scripts/tsconfig.json`, `bash scripts/check.sh`: pass.
- Red first: `a5a1e9a3`, 18 failing cases before the fix.
- A real pseudo-terminal closed, and SIGTERM to the `tsx` launcher alone, in a run and in `--stop` (stand-in adb, own lock): the command came back, the note was closed, the lock was held until then.
- Astra's 22 write positions of `--stop` (copy, notes marked `made`, every removed port taken again): no act repeated.
- 14 deliberate breakages; 13 noticed at once, the 14th ("a mapping stays planned") after the test added in `7849c020`.
- Not run: real phone, adb, Docker, LiveKit, Metro or Postgres.

## Limits
- If the note stays unwritable for the whole clean-up of a **run**, it still says `made` for what the run removed or closed, and a later `--stop` would act once more if the same thing is there again. The run acts anyway because it knows the thing is its own. One failed write does not do this.
- A silent phone: what was never sent to it stays `made`, so a later `--stop` may still remove it.
- A phone that is not connected: its app is listed in the last line of that `--stop`; then the note is closed and it is not remembered.
- `pidof` was not seen on a real phone. An app swiped away may still have a process; the text asks for Force stop, and unplugging also ends it.
- A `CREATE` that gets no answer in 10 s but finishes after `--stop` has already dropped would leave a database.
- A note written by the version before this one has no states: all its phone work is by hand.

## Dependency report
None.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
