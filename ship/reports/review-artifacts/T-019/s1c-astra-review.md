# PR 98 at 6af6625, base 01434f1

The 14 tests landed in 21c850b and were unchanged at head. No prior tests changed.
Lockfile install with scripts disabled, typecheck and lint passed. With local service access
and YAARIAN_DB_TESTS=1, test:m1 passed 229 shared, 170 backend and 319 mobile tests.
Mobile also reported 10 TODOs. The first sandbox run lacked loopback access.

## Extra cases

Apply s1c-astra-intake.patch at the repository root in a disposable copy of the head.
After the locked install and shared build, from projects/yaarian run
`YAARIAN_DB_TESTS=1 npm run test -w @yaarian/backend -- src/webhook-intake.test.ts --maxWorkers=1`.
The patch applies cleanly. The combined suite in scratch passed 18 and failed 5.

- F-T-019-1011. The aggregate code test saw a duration field on a separate per-request entry.
  The fixed stale code was present. The query and metadata exclusion test passed.
- F-T-019-1012. Both signed int64 strings (-1 and 9007199254740993) returned empty 400 instead of 204.
  The design requires stale processing, and the database column already supports these values.
- F-T-019-1013. Conflicting Content-Type lines produced 204 and one persisted row.
  A single webhook media type with quoted UTF-8 returned 415.
- The blocked insert returned empty 503 in about two seconds, left no row, and retry succeeded.
  Signed padded JSON at the exact chunked limit and multibyte event id boundaries passed.

## Mutation checks

Run the same command on a fresh scratch copy without the patch for each independent change
to services/backend/src/rooms/webhook.ts. The following results use the original 14 tests.

- Removing ON CONFLICT DO NOTHING, raising the body limit one byte, returning 204 immediately
  after the stale count, or replacing the missing room SID check with a comparison to
  "missing" each failed one test.
- F-T-019-1014. Insert `if (status === 413) { reply.raw.destroy(); return; }` before the error
  handler return at line 89. All 14 passed. The test helper fabricates a 413 on connection errors.
  In a separate control on unchanged production code, replacing the line 67 error handler
  in webhook-intake.test.ts with `req.on("error", reject);` also passed all 14.
- F-T-019-1015. Each change separately passed all 14 tests. Pass text.trim() to receive,
  set INBOX_STATEMENT_TIMEOUT_MS to zero, or use event.id.length instead of Buffer.byteLength(event.id).
  The first three added tests in the patch cover these behaviors.
