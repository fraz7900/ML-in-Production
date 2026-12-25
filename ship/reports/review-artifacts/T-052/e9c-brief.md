# T-052 E9c: a lost answer to a deletion is asked for again, and the small points (F-T-052-111 to 115, 121, 131 to 135, F-T-053-271)

The review of E9 and S2b (`data/reviews/t052-e9a-opus-r1.json` FAIL, `t052-e9b1`, `t052-e9b2`, `t053-s2b` PASS, in the main checkout; probes and tried repairs in `ship/reports/review-artifacts/T-052/e9-opus-r1/`, above all `lost.probe.test.ts` and `fix1` in `faults.js`). **The MAJOR (111) comes from the orchestrator's answer 2a, not from you:** the held 401 threw the key away although the contract promises a second try. The contract is clearer now: read `deletion.ts` again (commit in my message).

**Branch:** `agent/T-052-e9c-lost-answer` from `7b1f33c0`, then a plain merge of the contract's commit. The first commit: the reviewer's reproductions as red tests.

1. **111 (MAJOR):** when a 401 was held during the deletion, or our own 401 comes to any request while "we don't know" stands, the app asks the deletion ONCE more with the same key: 200 is the good news with its date; 401 ends the sign-in with today's text; anything else is "We don't know if your account was deleted. Please try again.", and the key stays. No loop: one question for each held 401, and at most one that is out. The tests that held today's behaviour on purpose change, in a commit that says why. Without a wish to delete, a 401 never leads to this request: a test holds that above all others.
2. **131:** once the request is out, "Keep my account" and the back button do nothing, judged at the tap by the controller's state and not by what is drawn.
3. **113:** the phone is cleared first, and the sentence is made when it is shown; if the date cannot be written in the phone's way, a plain date stands there.
4. **132, 134:** the delete screen is shown at ONE place whenever a deletion is out or its end is unknown, whatever is beneath (the app, the suspended screen, a screen built anew). So nothing is read twice, and a suspended person reads "We don't know" too.
5. **133:** an answer "active" or a renewal that succeeds after the failure ends the "we don't know"; the line does not stand in the way of the storage notice.
6. **135:** while the request is out, the hidden call is out of a screen reader's reach.
7. **121:** on the suspended and banned person's screen the sentence about an invitation code is left out; after a failure the first button says "Not now" instead of "Keep my account".
8. **115, 114:** the sentence about a phone that could not forget is said aloud, on both systems; the missing test.
9. **271:** no full stop behind the address; the blank in `ui/kit.tsx`.
10. **112:** nothing is built: after a new start the app says that its sign-in is over (the contract says so).

About 250 lines; count with the tests BEFORE the last ones; past 350 stop with the cut (points 1 to 3 first). App only. Checks, commands and the way to finish as in `e9-brief.md`: files ONLY with your write or edit tool, no heredoc at all. Text `data/pr-t052-e9c-body.md`.
