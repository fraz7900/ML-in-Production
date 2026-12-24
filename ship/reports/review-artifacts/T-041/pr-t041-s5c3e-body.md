test(yaarian): T-041 S5c3e the retry on 503 is narrow, and the last sentences

Branch `agent/T-041-s5c3e-last-words`, on top of `agent/T-041-s5c3d-review-points`. Tests, comments and documents only;
no behaviour changes. No dependency change. 66 changed lines.

## What changes
- **F-T-041-1541:** a test asks a closing again only after a 503 that took more than 4 s (the 5 s budget of a
  registration less 1 s of slack): a wait for the shared key takes that long. A quicker 503 stays a failure.
- **F-T-041-1542:** the comment says a person would tap again; the app does not ask by itself.
- **1501:** the pool comment in `app.ts` names the webhook's own writes, above all the leaves.
- **1502:** README and the comment at `endCallOf`: a row held by the ring sweep is ended by the sweep itself, as expired.
- **1503:** A3, A3b and A4c in `finish-on-ineligibility.md` no longer put one person into two live calls (migration 027).
  The head of the list says that A4e, A7 and B2 still do. A3b is one call now, so it no longer shows the limit of four
  clean-ups at a time. A4c says that its holder no longer delays A-B, because `lockCall` takes the account keys shared.
- **1381:** README: each held call row adds about 0.25 s to the pass.
- **1382:** a note in `calls/must-end.ts`: a database that goes silent inside a page holds the pass for the rest of it.

## Joining with the loop of 9750a987
The sentences for 1381 and 1382 are true with one page per pass and with page after page. A trial merge gives the same
two conflicts with or without this branch (the README paragraph on calls that may not go on, and
`calls-end-races.test.ts`). The new README line "A held call row costs ..." lands inside that README block: keep it.

## Results
- With every second closing answering 503 at once (a fault put in and taken out again), `calls-closing`, the twin test,
  the races and `replace.test.ts` all fail: 36 of 89 tests.
- Without it: the touched test files with replacement, must-end and the lock scans, 534 passed in 22 files; 55 lock
  sites, 0 violations. Typecheck, lint and `bash scripts/check.sh` green.
- Full backend suite and `npm run test:e2e`: not run for this branch (tests and text only).
