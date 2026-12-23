# T-033 S3c, fix pass 1

You know this slice; no read-back. Branch `agent/T-033-s3c-one-owner`, start from `5c169262`, new commits only.
At 5c169262: fresh Opus PASS (461, 462 MINOR), fresh Astra FAIL (481, 482 MAJOR; 483 to 485 MINOR). In the main checkout: `data/reviews/t033-s3c-opus-r1.json`, `data/reviews/t033-s3c-astra-r1.json`; tests in `ship/reports/review-artifacts/T-033/s3c-astra-r1/` and `s3c-opus-r1/`. First commit the reviewers' reproductions as failing tests.

**The common cause of 481 and 482:** the owner is shared now, but it still trusts that the screen shows only the buttons that are allowed. Two screens can exist for a moment. So the controller itself decides, at the start of every action and in the same step, whether the action is allowed in the present state; otherwise it does nothing.

1. **481:** `register` only when signed out and not busy. One request goes out, whatever the number of taps and screens, and only its own end switches `busy` off.
2. **482:** "Try again" (the read of the saved sign-in) only in the state `storageError`; the first load stays a way of its own. A read that was asked for before a sign-out or an erase never brings the old sign-in back, also when the erase fails.
3. Go through the other actions in the same way (`signOut`, "Sign in again", the retry of a failed erase, `screenShown`, `onForeground`): a small table in your message, action × state = allowed or nothing.
4. **461:** a new screen that finds `storageError` reads again by itself, once for each screen that appears, under the rule of point 2.
5. **483:** a sign-out that is started inside the first "signed in" notification leaves nothing on the phone: the save is in the queue before anybody is told, or it is checked again afterwards.
6. **484:** the owner keeps a copy of the three compared values.
7. **485, 462:** `docs/client-sync.md` says that the event socket belongs to the screen; `docs/call-lifecycle.md` adds to the condition for calls: without a screen no events arrive, so a hang-up or a block by the other person is not heard.
8. The text of the pull request: 461 and what an action does in the wrong state.

No new screens or texts. Red first, then green; the reviewers' tests green or you say why not. All tests of S3b and S3c stay.
Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm` or `mv`). A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, the table, results, open points.
