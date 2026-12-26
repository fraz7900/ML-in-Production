# T-048 A7d: one simple rule for the check, one closed door after deletion, words only with their status

The narrow last pass for the app repairs A6a1, A6a2 and A7 after Astra's second round (D-528). Results in the main checkout: `data/reviews/t048-a6a1-astra-r2.json` (FAIL, 487), `t048-a6a2-astra-r2.json` (FAIL, 491), `t051-a7-astra-r2.json` (FAIL, 359), `t048-a6b-astra-r2.json` (PASS); reproductions with a real React `ship/reports/review-artifacts/T-048/astra-a6d/` (its README says how to run each).

App only. **Branch:** `agent/T-048-a7d-last-points` from the head of A7c. First commit: the reproductions as red tests.

1. **The check after refused connections (F-T-048-491 MAJOR, 471, 492, 493).** Three reviews found a new hole each time, because the check is passed on between renewals and answers. Replace that by ONE rule in one place:
   - While the sign-in counts as good and the connection for events is not open, the account's status is asked after the third failure in a row and after that again and again, never more often than once in 5 minutes with a random part, and at a return to the app if the last asking is more than a minute ago.
   - A renewal may go before it and never replaces it. A lost or refused answer counts as asked, nothing more; the next turn asks again.
   - It ends when the connection opens or the person is signed out, suspended or deleted. An answer that was asked for before the connection opened is thrown away (492).
   - Remove what this makes unnecessary; the code should get shorter. At most one asking under way. A server that is down for an hour does not get a storm from a thousand phones: say your numbers.
2. **After a deletion (F-T-048-487 MAJOR, 486):** from the moment a sign-in is given up, suspended or deleted, its client and its socket are closed for good, and nothing falls back to a client without that guard; frames of a socket that was stopped are ignored. Look for every place that makes a client from a session without the guard: list them.
3. **Words with their status (F-T-051-359 MAJOR):** the table names for EVERY word of the contract the statuses under which it counts; a word that is not in the table, or with another status, gives the general sentence. Not "valid unless listed". A test takes all the pairs that our server really sends (from its source) and compares: each keeps its meaning, and no other pair opens a screen or gives an advice.
4. **F-T-051-360 (MAJOR, older):** the registration screen says nothing while its question is on top; what is still true is said when the form is seen again.

At most 350 lines with tests; past 420 stop with the cut (1 and 2 first). Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`; edits only with the edit tool; the full app run once at the end. Text `data/pr-t048-a7d-body.md`. Open cases: stop once with options and your recommendation, above all if the rule in point 1 breaks something that you know and I do not.
