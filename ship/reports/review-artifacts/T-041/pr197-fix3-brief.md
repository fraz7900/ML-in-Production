# #197 (T-041 S2, tables for practice calls): last narrow pass (D-325)

Branch `agent/T-041-s2-schema`, start from head `4e98401dbc71c506280616563ecc4e107a04305c`. New commits only.
Fresh Opus passed this head; fresh Astra closed all seven earlier findings and failed it for two of the same kind: a sentence can still get into a new table through a REFERENCE, if the account or the call reference it points to was made by hand in SQL. The S2 brief says that the database itself refuses free text in every new table. Findings and test: `data/reviews/pr197-astra-r2.json` (F-T-041-421 to 423), `ship/reports/review-artifacts/T-041/pr197-astra-r2/review-r2.test.ts` (main checkout).

## Fix, only `026_talk_requests.sql` and `talk-schema.test.ts`
1. **421:** a named CHECK with the shape of an account id, exactly as the server makes it (find `newOpaqueId("acct")` and the contract; quote file:line in the PR text), on `talk_requests.requester`, `talk_requests.recipient`, `call_kind_restrictions.account_id`, `call_attendance.account_id`. A practice call's caller and callee follow from the key that binds it to its request: prove that with a test instead of a second CHECK on `calls`. Friend calls, `accounts` and all older tables stay unchecked.
2. **422:** the same for `call_attendance.call_id` with the shape of a call id.
3. **423:** the fixture for the upper-case key gets a fixed value with letters.
4. The checks refuse line breaks and trailing text; test one bad value for each column, and the good one.

If the seed, a fixture or an older test uses account or call ids of another shape in one of the NEW tables, change that fixture and say so. If the server itself ever makes another shape, STOP and tell me.

## Rules
- The reviewer's two tests go in first and fail. No older assertion is weakened.
- Run `talk-schema.test.ts` with one worker; typecheck and lint beside it; then `bash scripts/check.sh`. Another agent uses the test database.
- Broken copies: each new CHECK removed once; list the failing test.
- **Push once.** GitHub starts no checks at the moment (D-308), so the pull request will show red "not started"; that is expected.
- The text of the pull request says what changed since 4e98401d. Finish with a message: head, results.
- A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`, no deletions, nobody pushes to `main`.

Others build on this branch (#205, #206, S4a): change nothing else, so that they can take it in without conflicts.
