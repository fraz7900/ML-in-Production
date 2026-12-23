# #206 (T-041 S3b): small pass after two PASS reviews at 3849048e

You know this branch; no read-back. Start from `3849048e`, new commits only. Both fresh reviews passed; these are MINOR points. They go in now because #206 gets a new head anyway when #197 and #205 are merged.
Findings: `data/reviews/pr206-opus-r1.json` (641 to 645) and `data/reviews/pr206-astra-r1.json` (661 to 664); probes in `ship/reports/review-artifacts/T-041/pr206-opus-r1/` and `pr206-astra-r1/` (all in the main checkout).

1. **641 / 662:** a practice call without `planned_end_at`: GET and `end` answer as for a missing request (404), never 500; a stored `end` stays stored.
2. **642 / 663:** the sweep and `readCall` get a test with a real row of kind `open` (026 allows it) whose room is ready, and with a missing time, BEFORE a second due call in the same pass: both end as `lost`, and the later steps of the pass still run. Taking out `ELSE '-infinity'` or the COALESCE in either place must turn a test red.
3. **644 / 664:** friend calls compared with exact values against the stored row at ring, accept, end and expiry (the Astra probe shows how); after an end by block BOTH people are free for a new call.
4. **661:** the scan sees a state assignment after `\t`, `\r` and a backslash line continuation inside a literal; the CASE control stays harmless.
5. **643:** an UPDATE inside a CTE is judged only up to the closing bracket of the CTE, if that is a few lines; otherwise it goes into the list of known limits.
6. **645:** the stored row's type of `end_kind` also allows `legacy`; the causes that `finishCall` accepts do not change.

Red first, then green; no existing test weakened. Checks: typecheck, lint, `calls-kind`, `lock-sites*`, `one-live-call`, `backend.test.ts`, `bash scripts/check.sh`; at most 2 workers. Push once; #206 stays a draft. New text into `data/pr206-body.md`.
Commands as in D-331; no heredoc this time. A blocked git command: report the code and wait. No `git fetch`, no install. Not in this slice: `packages/shared/**`, rooms/**, safety/**, migrations. Finish with a short message: head, results, open points.
