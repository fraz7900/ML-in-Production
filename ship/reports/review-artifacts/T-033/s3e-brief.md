# T-033 S3e: a block or a report that failed reaches the person (D-351)

You know this area. First answer in at most eight lines HOW you would do it (where the notice lives, which screens show it, what happens at sign-out), then STOP until I reply.

- New branch `agent/T-033-s3e-failed-safety-notice` from `9449668d` (S3d; the Opus review passed it, Astra follows; it does not change now).
- In the main checkout: F-T-033-541 and 542 in `data/reviews/t033-s3d-opus-r1.json`, with the reviewer's probes in `ship/reports/review-artifacts/T-033/s3d-opus-r1/`; D-345, D-351 in `ship/decisions.md`; `docs/project-map.md`; `docs/threat-model.md`.

## Why
Somebody blocks a person, leaves the screen, and the request fails. Nobody tells them. They believe that this person is blocked, and is not. The same with a report.

## Build
1. The result of a block and of a report belongs to the signed-in session, not to the screen. If it fails and its screen is gone, a notice appears on whatever screen is shown and stays until the person acts: "Couldn't block NAME. Try again." with "Try again" and "Close"; for a report "Couldn't send your report about NAME. Try again." The words of the existing texts are kept where they exist. While its own screen is still shown, everything stays as it is today: one message, not two.
2. "Try again" sends the same request once. A success removes the notice without a further word. Two failures about the same person are one notice.
3. The text of a report is kept only in memory, only until it is sent, closed or signed out; never on the phone's storage, never in a log.
4. At sign-out and at the end of a sign-in the notice and the text go away; nothing of them can reach the next account.
5. **542:** the two missing tests (the reviewer's D1 can be taken over).
6. A block during a call: today's behaviour stays (the call stops first).

Not in this slice: sending again by itself, "calls off" and the consent switch (their screens are not shown today; name them in the text as places that need the same before they are switched on), the server, `packages/shared/**`, packages.
About 300 lines with tests. Red first. Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request; text into `data/pr-t033-s3e-body.md`. Commands as in D-331 (no heredoc at all, no variable in a redirect, no `rm` or `mv`). A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: head, results, open points.
