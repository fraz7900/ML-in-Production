# PR 98 round 2 · PASS

Reviewed 6af6625..4ea2ba1addc3acc5076b20c78fa5fedcd0bdd430. The test commit
07a33ea precedes the production fix. No open delta findings. Keep this slice together.
347 of the 538 added lines are tests for one intake path. This exceeds the 400-line
target but remains below the protocol's roughly 600-line split threshold.

From projects/yaarian, npm ci --ignore-scripts, npm run typecheck, npm run lint
and YAARIAN_DB_TESTS=1 npm run test:m1 succeeded. Shared 229, backend 184,
mobile 319 passed with 10 TODO. The locked install reports 23 moderate advisories.

## Reproduction

Use disposable copies of the backend with the locked dependencies and shared build.
From services/backend run YAARIAN_DB_TESTS=1 ../../node_modules/.bin/vitest run
src/webhook-intake.test.ts --maxWorkers=1 after each independent change.

- Use the 6af6625 test file with s1c-astra-intake.patch against 4ea2ba1 code.
  All nine additions passed. The only failure in 23 cases is the former privacy
  check requiring nonempty logs for requests that now correctly log nothing.
  Append just the nine tests to the current suite and all 37 pass. All 11 excluded
  strings remain. The current test additionally requires exactly the two expected
  fixed-code records from signed stale and malformed inputs (1011).
- Current cases for 1012 preserve -1, 9007199254740993 and both int64 endpoints
  as decimal strings in Postgres with one stale code each. Zero remains the SDK
  missing-field sentinel. Duplicate media types including identical lines return
  415. Quoted UTF-8 returns 204 (1013).
- Apply s1c-r2-astra-intake.patch at the repository root to the current suite.
  All 31 pass. Both unmatched quote cases return 415 without storage. Signed bad
  JSON, bad field types and values one beyond either int64 bound return empty 400
  with one malformed code. Absent, expired, differently signed or mismatched
  credentials on those bodies return 401 without counts or writes (1001).
  Both fallback outcomes return before projection. Only receive with skipAuth false
  can reach the insert. The verifier uses the same issuer, required expiry and
  five-second tolerance, and compares the digest of the original bytes.

## Mutations

Repeat the eight independent webhook.ts changes from s1c-astra-review.md against
the current 28 tests, moving the 413 destruction to just before line 112. All eight
failed as expected. Conflict removal failed idempotency, the raised body limit and
reset each failed the cap test (1014), early stale return failed storage, and the
SID change failed malformed validation. Trimming failed padded chunked JSON, zero
timeout failed the locked insert and code-unit length failed the multibyte id test
(1015). Also repeat M06 and M12 from s1c-opus-mutate.py. Removing SET LOCAL
failed the locked insert and removing the target cap failed the four-field byte
boundary test (1002).
