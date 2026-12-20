# F-T-025-304 (MINOR, new): imprecise test sketches (A4b second case, A7b(2) outside holder, A6 citation)

Design check (not executed). Review of PR #52 at db3c70f, `finish-on-ineligibility.md` §6.

1. A4b second case (lines 356-359): "holds one call's lock (a token mint with a 2 s probe)", and "the held one" must
   end "within one interval + 0.5 s of the release". The token route checks eligibility before its probe
   (`rooms/routes.ts:33-38` come before the probe at line 55). So a mint never holds an ineligible call across the
   probe. If the held call is eligible, the scan never selects it, there is no head-of-line wait, and the case passes
   without testing anything. The sketch has to make the held call ineligible during the probe with an edit that does
   not take an account lock, for example `DELETE FROM consents` or `INSERT INTO blocks`. `UPDATE accounts` would wait
   on the mint's account lock.
2. A7b(2), ordered-acquisition check (lines 390-392): "an outside connection holds A's lowest-id live call". It must
   hold the row with a plain `SELECT ... FOR UPDATE` on `calls`. If it uses `lockCall`, it holds account A, so
   `setAccountStatus(A)` blocks on the account lock. Then the NOWAIT probes succeed even if the call order is wrong,
   and the check proves nothing.
3. A6 (line 375): "B's answers 401 (`friends.ts:64`)". B is suspended, so B's consent PUT fails earlier, in
   `viewer()` (`consent/routes.ts:79` → `auth/routes.ts:30-32`, which requires `accounts.status = 'active'`).
   `friends.ts:64` is not reached. The 401 is correct; the citation is wrong.

## Proposed fix

Correct these in the T-025.1, T-025.2 and T-025.3a slice briefs. No change to the design.
