## T-041 S5c3f: the small open server points, collected

Tests, the test-side lock scan, comments and documents only. No behaviour of the server changes. Base: `ce1edd91`.

## What changes
- **Token request whose sign-in ends (F-T-041-1461).** The comment in `rooms/routes.ts` now says what is true: the minting transaction stores nothing, no token expiry above all. Where a missing room had to be made first, the step before has already stored the caller's identity mapping and the room's reservation. `rooms-token-signin.test.ts` has that case: 401, no expiry, and the mapping is there, which also shows that the test went through the repair.
- **Twin tests and rate limits (F-T-041-1462).** `calls-end-twin.test.ts` switches off only the registration limit for everybody (`registerGlobal`). Every other check goes to the real method.
- **Lock scan, rule S0-12b (F-T-041-1601, 1621, 1622).** An `UPDATE calls` is judged up to the next one or the closing bracket, whichever comes first, so a second UPDATE's state check never serves the first. Brackets are counted with dollar-quoted text blanked and the backslash of an escaped quote dropped. `$${n}` is a numbered parameter, not the start of dollar-quoted text.
- **Lock scan, continued lines (F-T-041-1602, 1623).** Lines are joined only after an odd number of backslashes.
- **Ring time (F-T-041-1624).** `calls-kind.test.ts` checks that the stored ring time is exactly the configured one.
- **Locked attendance table (F-T-041-1681).** Since friends' rings have their own timer, the old test watched nothing the closing pass can delay. It now watches the next maintenance pass, through the deletion of an expired report. The comment in `rooms/attendance.ts` says what waits.
- **Pool comment in `app.ts` (F-T-041-1682).** No change: it already names the loop for abandoned calls and the leave events.
- **`docs/finish-on-ineligibility.md` (F-T-041-1581, 1582).** A7b is named with the set-ups that cannot be stored as written; A3b no longer counts as a test with a second wave of clean-ups.

One more known limit is named in the scan's comment: the words `UPDATE calls SET` inside an SQL value end the statement there.

## Checks
- Each new scan form was red before the repair. The two cases that guard the repair itself (`$${n}`, three backslashes) passed before.
- With the ring time doubled in the server, the ring-time check is red. With the closing pass's limits raised to 12 s, the new maintenance test is red.
- All lock scans and the touched test files: 19 files, 469 tests passed; 55 lock sites, 0 violations.
- `npm run typecheck`, `npm run lint` and `bash scripts/check.sh`: clean.
- The full backend suite and `npm run test:e2e` were not run.

## Dependencies
None.
