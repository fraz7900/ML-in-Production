# T-033 S3b, pass 1 after the fresh Opus review (PASS at 6b15c4a3, five MINOR)

You know this slice; no read-back is needed. Branch `agent/T-033-s3b-renew-margin`, start from `6b15c4a3`, new commits only. No Astra review has run yet, so these points go in first.
Findings: `/home/fraz79/projects/paseo-trial-repo/data/reviews/t033-s3b-opus-r1.json`; the reviewer's tests: `ship/reports/review-artifacts/T-033/s3b-opus-r1.test.ts` in the main checkout (R1, R2, R3 and one R4 fail at 6b15c4a3 on purpose). Decision: **D-335** (changes D-330 in one point).

1. **362 (the most important).** An attempt to which the server gave no useful answer (no network, time-out, a 5xx) blocks the next one for ONE MINUTE only, not for an hour. After a success, a 429 or another 4xx the hour stays. Both limits are counted as in D-330 (either clock). Still one attempt at a time, and an ordinary (not forced) attempt still only when fewer than 20 days are left or the date is outside the expected range.
2. **363.** Also try when the event socket opens (that is the moment the phone is really online), through the same `maybeRenew(false)` with the same limits. Find the one place where the app already learns this; do not add a second socket listener or a timer. If it needs more than a few lines, or a change in `packages/shared/**`, stop and tell me.
3. **364.** A return to the foreground during a running attempt is remembered, and checked once when the attempt ends (with the limits of point 1).
4. **361.** If the date of the last attempt lies in the future by more than a day, it is set to now, so that a corrected date does not block.
5. **365.** If `load()` rejects, the app shows the existing storage error screen with "Try again", not an endless spinner. No new screen, no new text.
6. The sentence "a date set back cannot block" in the comment and in the text of the pull request must be true afterwards.

Red first, then green; take over the reviewer's tests (R1 to R4 now green). Add: a server that answers 503 for ten minutes while the app returns to the foreground every five seconds gets at most ten attempts; a 429 waits the hour.
Checks: typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once, when all is green; no pull request. Update `data/pr-t033-s3b-body.md`.
Commands as in D-331: new scratch files with the Write tool, full paths, short plain commands, no heredoc, no variable in a redirect. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.
