# T-033 S3e, fix pass 1

You know this slice; no read-back. Branch `agent/T-033-s3e-failed-safety-notice`, start from `70003b7f`, new commits only.
Fresh Opus FAIL: 581, 582 MAJOR; 583 to 590 MINOR. The words of 581 come from my brief, not from you. In the main checkout: `data/reviews/t033-s3e-opus-r1.json`; tests `ship/reports/review-artifacts/T-033/s3e-opus-r1/`. First commit the reproductions as failing tests.

1. **581 (MAJOR): the words are true in every case.** Box: "NAME may not be blocked. Try again." and "Your report about NAME may not have been sent. Try again." The server's own `block.applied` for this person counts as success and takes the box away, also when it comes before the failure is noted.
2. **587 (older, same flaw) on the block's own screen:** "This person may not be blocked. Please try again."
3. **582 (MAJOR):** a request for a block on a call belongs to the session from its start, not from the closing of the screen: whatever happens to the screen, a failure is found again. The same for reports and for the other two screens, if they have the same gap.
4. **583, 584, 585, 589:** as the reviewer says: a second equal report gets its own result; "Close" while a new try runs means "tell me if it fails again" (the box comes back); after a success from the box no old failure stays on another screen; a test that the box appears by itself.
5. **586 (older):** a late success of a block closes only the chat of that person.
6. **590:** the box takes at most a third of the height and scrolls inside; "End call" and "Send report" stay on the screen on a small phone (by the layout; name what must be tried on a real one).
7. **588** belongs to the server and goes to the backlog. "Try again" for a report whose answer was lost can store it twice: name it in the text.

Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.
