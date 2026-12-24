# T-041 S5c2, fix pass 1: the four seconds really hold

First Astra round at `128515d0`: FAIL with two MAJOR on the same rule, two MINOR (F-T-041-1361 to 1364, `data/reviews/t041-s5c2-astra-r1.json`; tests in `ship/reports/review-artifacts/T-041/s5c2-astra-r1/`, above all `timing.test.ts`; main checkout, read only). The Opus round was PASS. 672 comparisons of the list query and 100 races were right.

Branch `agent/T-041-s5c2-held-row`, new commits on top of `128515d0`; the later branches take it in when the groups are joined.

1. **1362:** the question "may I still ask?" comes directly before the request goes out, AFTER the signing; it goes through the probe and the close paths alike, and `HeldTooLong` pauses in both.
2. **1361:** the server learns only from the database's reply that it has the row; if that reply is slow, the row has been held longer than the clock says. The rule becomes sure by a reserve: the last request begins at most 3.5 s after the reply (a constant with the sum beside it: 4 s less 0.5 s for a slow reply). If you find something exact that is as simple and does not count the waiting for the row, take that and say why. Design section 5, README and comment say the same: "no new request later than about 4 seconds after the row was taken".
3. Tests at both sides of the limit; a limit raised by 0.5 s must turn one red. The reviewer's two cases (a reply 600 ms late, a signing 600 ms late) red first.
4. **1363:** ring first and wait for its push, then accept.
5. **1364 is not repaired here** (a token request for the pair's OLD call can hold up a block of the new call for about 7 s; it was so before): one line in the text as a known limit and one in the design; I put it on the list before calls are switched on.

About 90 lines; past 130 tell me. CRITICAL area (`rooms/**`): nothing else changes. Checks: the held-row, stale-room and clean-up files, typecheck, lint, check.sh (faults with `--fsModuleCache=false`). **Ask me** before the full backend suite and `npm run test:e2e` (once each). The rule about the user's phone test (`pgrep -af "phone-call-test.ts"`) holds. Push once, text `data/pr-t041-s5c2-body.md` (it lies in t-041-197-review-opus; make your own copy in your folder), finish with head and results.
