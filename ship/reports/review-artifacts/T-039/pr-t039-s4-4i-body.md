T-039 S4.4i (A): the phone test command, open points before the measured test (D-446), points 1 to 6

Base `6dc1b45e`. Head `88d1a8ee`. Branch B (`agent/T-039-s4-4i-b-words`, points 7 to 9) sits on top.

## What changed
| Point | Findings | Change | Test (`phone-test-gate.test.ts`) |
|---|---|---|---|
| 1 | 905, 911, 1321 | One more look between the Postgres connection and `CREATE DATABASE` (`onDatabaseCreating`) | `database, the connection standing, ...`; `1321: ...`; `... at any wait of a run begins nothing more` (every wait, Ctrl-C and unwritable note) |
| 2 | 1345 | A lost answer to `CREATE` keeps the name in the note; screen and `--stop` treat it as perhaps there | `1345: a lost answer ...`; `1345: a connection that never stood ...` |
| 3 | 1341 | adb's `cannot rebind existing socket` means not ours: never removed. Any other failure stays uncertain | `is not removed after adb refused to take it` |
| 4 | 1344 | `--stop` tries the note first and before each phone act; the first failed write stops the rest and says what was done. It names when the run began before it touches a phone, and Ctrl-C does not end it during the phone part | `--stop acts only when it can write down what it did` |
| 5 | 1322, 1342, 1343 | One lock name for the whole computer, no owner file. A run keeps it until every adb command it sent has come back (at most 65 s), also over Ctrl-C; what is then still out is named as perhaps still coming | `one phone belongs to one run` |
| 6 | 1346 | The token warning is shown also when stopping Docker fails | `the warning about a token` |

One old test changed: the three `1183` cases answer their hung command only after the run returns, so they set `adbWaitMs = 10`. Their assertions are unchanged.

## Screen text, changed or new
- Refusal of a second run: "... from this folder" is now "... or --stop is starting or running on this computer, perhaps from another folder".
- Refusal of `--stop`: adds "perhaps from another folder".
- `--stop`: "Could not update the phone-test run note" is replaced by "... so --stop ends here. Already done on the phones: ...". New: "... so --stop changed nothing", "Cleaning up the phones of the run that began ...", "--stop is cleaning up the phones and ends by itself ...".
- End of a run: "Waiting for a command to phone N, at most 65 s ...", "Still waiting for a command to a phone ...", "... is perhaps still coming: adb ...".
- "port P on phone N was not mapped: something else mapped it just now. It is left alone."
- Step 3: "Postgres did not confirm that the test database was made ...", and "Leftover: Database ... (perhaps there: ...)".

## Limits
- The version in use before this has a lock per folder. Neither sees the other: do not run both.
- A command can still arrive late after `kill -9` of the command, or after adb itself ran into its 60 s limit.
- A newer run that crashed holds no lock, so an old `--stop` of another folder may tidy its leftovers. It says from when its note is.
- If the write fails right after an act of `--stop`, the next `--stop` does that one act once more, and the sentence says so.

## Dependency report
None.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
