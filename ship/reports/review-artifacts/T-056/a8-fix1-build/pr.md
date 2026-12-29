fix(yaarian): small findings in the shared file store (T-056 A8)

The file store stays switched off.

## Behaviour
- A saved file is still answered with its id when the `files_nearly_full` warning cannot be written (F-T-056-430).
- A full store still answers `files_full` when that warning cannot be written (F-T-056-543).

## Words only
- The exact range of the storage sums (F-T-056-414).
- A COMMIT that the database refuses each time stops the small clean until it is repaired (F-T-056-361).
- README: one account line may hold only a small share of `FILES_MAX_TOTAL_MB` (F-T-056-361).

## Tests
- Switch: a limit with a trailing newline, the log of a pool's error, which failure is reported at close (320, 331, 240).
- Off: more content types and methods, a file reference as an object (241, 262, 263, 542). The app with the consent setting off and the one with it on are both judged (551).
- Clean-up: a connection released after a failed query, a lost COMMIT with and without an error code, a longer poll (330, 360, 365).
- Store: the exact least time at each guard, no statement on a refused connection, a case that no longer depends on a fast server (450, 460, 461, 451).
- Import guard: the name is refused wherever it stands, also as a plain string, with more spellings checked (550).
- Store and switch: the answered id is that of the saved row, no statement on a refused second connection, the app is closed when its start fails (552, 554, 553).

## Test plan
- [x] Typecheck and lint
- [x] The six touched test files: 152 passed
- [x] Each new or changed check fails with its fault put into the source (330: shown by the count of connections left out, see below)

330 is a repair of a test's own clean-up, so no test result changes: with the query forced to fail, 0 connections stay checked out with the repair and 1 without it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
