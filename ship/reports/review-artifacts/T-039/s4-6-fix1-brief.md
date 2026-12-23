# T-039 S4.6, pass 1 after the fresh Opus review (PASS at 45de7c7c, eight MINOR)

You know this tool; no read-back. Branch `agent/T-039-s4-6-delay`, start from `45de7c7c`, new commits only. In the main checkout: `data/reviews/s4-6-opus-r1.json` (561 to 568); reproductions `ship/reports/review-artifacts/T-039/s4-6-opus-r1/`.
The plain delay is right (at most 8.8 ms late on a busy computer). What is wrong makes a slow connection look better than it is, and that is the direction in which the user would be misled about the 30 seconds. So these go in before anything is measured.

1. **561, 568, 564: one instance for each phone, with several ports.** `startDelay` takes a list of port pairs (3000, 17880, 17881 for one phone); the rate limit and the hold count for all of them together, as one radio link does. A busy connection does not hold up another for seconds: the connections take turns piece by piece. `hold` can be switched on again when the last one is over; only two at the same time are refused.
2. **562:** after a hold, bytes that came in during it arrive as over a link that was dead: not earlier than their own delay counted from the end of the hold. Say in one sentence which model you took, and test it at 1,000 ms.
3. **563:** with a rate limit a message is never faster than its size allows: the last byte of n bytes arrives not before n / rate.
4. **565:** `setNoDelay(true)` on both sides.
5. **567:** settings of a wrong type are refused (numbers must be finite numbers, ports whole numbers).
6. **566:** a test that fails when the delays of pieces add up.
7. The text of the pull request: the missing limits of 568; the reviewer's estimate (marked as one) that a call start costs about three round trips for each side, one of them the handshake; that sound over 17881 falls behind when the rate is below its need; the lines that S4.4 needs, new.

If a point needs much more code than it is worth for a measuring tool, say so instead of building it. The whole program should stay under about 260 lines.
Typecheck, lint, the tests of `scripts/` four times, twice of them with two busy workers beside; `bash scripts/check.sh`. Push once; no pull request. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, lines, results, open points.
