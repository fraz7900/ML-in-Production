# T-052 S2a · Astra full review · PASS at 4a271561

1170, 1171 and 1172 fixed. Two open MINORs in result.json. Known 1240 and 1241 remain open.

1. Both directions and multiple reports passed. Friend showed ring time and unanswered, then acceptance time and answered through end, closure, replacement and deletion. Practice began accepted through the real routes. Open request returned 400 and end returned 404, so open creation and end used fixtures. Staff and reports used real code for all three.
2. Preserved and closed reports refresh without other column changes. Ordinary expiry removes the copy. 1260 needs manual SQL with just the caller matching. Checking both parties fixed the reproduction in memory. No production call delete or cascade found. Test DELETE fires the trigger, TRUNCATE bypasses it.
3. Staff report locks lead to staff log writes and plain reads. No reverse call-row or pair-key dependency found. Replacement reads reports before ending a call. POST reads calls with compatible AccessShare. Keep 1240 for S5 and retry 55P03/40P01 with a short lock limit even for one call with multiple reports.
4. With 200k added calls and reports, ALTER took 28 ms (reports AccessExclusive), index 280 ms (Share), function 1 ms, trigger 1 ms (calls ShareRowExclusive). Locks last to commit. No heap rewrite. A call writer delayed 043 and an old insert queued behind it. Old reports read live and acquired exact facts on delete.
5. Each staff SELECT joins once, using one source throughout. Missing ID gives null, missing both sources gives not_stored. Rollback, same-line stability and deliberately conflicting copies passed. ISO preserved microseconds across five zones. Staff Date has milliseconds and renders UTC minutes. Non-ISO Kolkata text lost precision of the instant and pg failed to parse dates across non-ISO styles. Registration already returned 500 there. The accepted in-flight acceptance/deletion limitation remains.
6. Map retention and sampling match vocabulary, opaque ID and non-text conventions. No other report reader relies on calls. Wrong pairs returned the same 404 as unknown. Replies, application logs and push paths showed no new fields. Database error logs retain the README caveat. No timing equivalence claim.
7. Legacy fixture assertions remain. Backfill replacement approved. 1261 lost one case. The received fault passed 7/7, failed the original callee case and failed with that tuple restored (clean 8/8).

From services/backend run bash with ../../../../data/t052-s2ar2-a/ and the scripts below. No tracked edits.
- checks.sh passed 1,235 tests in 92 files, 72 lock sites, 0 violations. Yaarian npm run typecheck and npm run lint passed.
- faults.sh control 7/7. Assertion failures out of seven for millisecond trigger 2, skipping closed 1, missing call-ID check 1, always answered 1. Single loaded faults, cache off.
- confirm.sh head 8/9 with only 1260 red. Pair condition 4/4. The final probe uses a stateful media stub and checks payloads because ring delivery is asynchronous. No real media, full backend run or production deployment.
