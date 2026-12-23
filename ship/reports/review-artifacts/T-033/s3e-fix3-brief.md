# T-033 S3e, last small correction (the user's answer to D-360: a)

From `a37a6c4d`, in your folder, branch `agent/T-033-s3e-failed-safety-notice`. Findings: `data/reviews/t033-s3e-opus-r3.json` in the main checkout; the reviewer's tests and the tried repair (`propose.cjs`) in `ship/reports/review-artifacts/T-033/s3e-opus-r3/`. Only these five points; about 80 changed lines, most of them tests.

1. **641 (MAJOR): going back is not reading.** Leaving a chat or a profile, also by another tab, no longer drops a failure; it goes to the box, and stays until "Close", "Try again" or a success. Whoever had already read it sees it once more; that is accepted (D-360). First take the reviewer's 641 tests over as failing tests. Three of your tests state the opposite: change exactly those, and name them with the old rule, the new rule and D-360.
2. **642:** a new report from the same screen about the same person takes the place of the older failed one there.
3. **643:** a late success is handed on as unseen, so that the chat with the blocked person closes and the friends are read again.
4. **644:** the missing test: closing an ended call reads what the call's screen said, and keeps what the chat beneath it said.
5. **645, the words** (also in the PR text and the notes):
   - box: "We don't know if NAME is blocked. Try again."
   - screen: "We don't know if this person is blocked. Please try again."
   - The line about a report stays.

**Not now:** "Close" on an ended call also reads a report's failure at the bottom of a screen that does not scroll. Calls are switched off; write it under "Open before calls are switched on" in the PR text. Nothing else changes, and no other idea goes in: it would need another round. If a point does not work as written, stop and tell me.

**Checks:** the mobile tests of the slice while you work; at the end the whole mobile suite, split into independent parts that run side by side (at most 4 workers altogether), typecheck, lint, `bash scripts/check.sh`. Break each of the five points once on purpose and see a test turn red. No existing test gets weaker.

**Rules:** Write and Edit tools for files, short plain commands with full paths, no heredoc, no variable in a redirect, no `rm`, no `git fetch`, no install (D-331). A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Push once, when all is green; no pull request; bring `data/pr-t033-s3e-body.md` up to date. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: head, changed lines, tests changed and why, results. Then a fresh Opus and a fresh Astra review the slice.
