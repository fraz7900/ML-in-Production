# T-033 S3e, fix pass 2, the last one (D-355)

You know this slice; no read-back. Branch `agent/T-033-s3e-failed-safety-notice`, start from `6e48b50a`, new commits only. Exactly these points.
Second fresh Opus FAIL: 621 MAJOR, 622 to 624 MINOR. In the main checkout: `data/reviews/t033-s3e-opus-r2.json`; tests and tried repairs (`propose.cjs`) in `ship/reports/review-artifacts/T-033/s3e-opus-r2/`. First commit the reproductions as failing tests, as far as they run without the package that we do not have; name the others.

1. **621 (MAJOR):** a failure shown on a chat or a profile counts as seen only when the PERSON does something with it: tries again, closes it, or leaves the screen themselves. If the screen goes away without that (built anew, app in the background), the box shows it. For block and report, from chat, profile and call, in one rule and one place. That somebody who has read it may see it once more is accepted.
2. **622:** `block.applied` before the failure: the chat's own message goes too, not only the box.
3. **623:** a block or a report that gets no answer within 30 seconds counts as "may not": the same words, the request is given up; a late answer or `block.applied` still counts as success. No other request changes.
4. **624:** when another person's call replaces a call, the open report form and a message about the first person close; nothing can be sent about the wrong person. (The reviewer's one line.)
5. The text of the pull request: true for all this; rounds and passes counted; what must be tried on a phone.

Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.
