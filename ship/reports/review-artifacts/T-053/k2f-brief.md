# T-053 K2f: a lift never saves a live call, and no suspension starts after its own end (F-T-053-401, 402)

The second reviewer's group A4: K2 FAIL (`data/reviews/t053-k2-astra-r1.json` in the main checkout; reproductions `ship/reports/review-artifacts/T-053/astra-a4/review.mts` for 401, `deadline.mts` and `channel.mts` for 402). K1, K2b to K2e and S6b passed.

**Branch:** `agent/T-053-k2f-lift-and-end` from the head of K3b2. First commit: both reproductions as red tests in our own suite.

1. **401 (BLOCKER):** a suspension or a ban ends the person's live call, also when it is lifted at once. Today the pass that ends calls (`calls/must-end.ts`) looks only at the present status, so a quick lift takes the reason away and the call goes on.
   **Repair:** `lift` refuses while a call of this person is live (`ringing` or `accepted`, any kind), read under the account's key: nothing is stored, no log line, an answer of its own, for example `call_ending`. The command says in simple words that a call of this person is just being ended, to try again in a few seconds, and that the server must be running for it. The rule in `must-end.ts` that a vanished cause spares the call STAYS as it is.
   To find out and tell me: can a call of this person begin, or be accepted, between the read and the commit (which key holds it off)? Does the same hole exist where a lift closes an account that its person deleted? Is there a live call that the pass never ends, so that a lift would be refused for ever?
2. **402 (MAJOR):** the end of a suspension is judged again by the database's clock AFTER the last wait of the decision. If it is over by then, everything is rolled back and the answer is `bad_end`. The cheap check at the beginning may stay. The answer after such a rollback is `bad_end`, never `unsure` or `not_stored`.
3. **Say it once, where the promise stands:** nobody can tell a suspension from a block WHILE IT LASTS; after a lift the friendship is back, and that shows that it was no block. (Known and accepted, D-523; no code.)

Faults of your own for both, each red. At most 200 lines with tests; past 300 stop with the cut. Checks, commands and the way to finish as in `k3-brief.md`; own test database; the full suite once at the end. Text `data/pr-t053-k2f-body.md`. Open cases: stop once with options and your recommendation.
