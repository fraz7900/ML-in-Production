# X1: a body limit that fits what the app sends (F-T-056-61)

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, `docs/review-protocol.md`. Work rules: section "Both" of `ship/reports/review-artifacts/T-052/e6-s1-t1-brief.md` in the main checkout (read only).

**Fault (MINOR, pre-existing).** The public server takes a body of up to 1 MiB on every route (Fastify's default), reads it whole into memory and only then asks who is calling. The largest thing the app sends is a few kB.

**Goal.** The public server refuses a body over **16 KiB** (16,384 bytes) with 413 before it reads the rest and before the sign-in. The LiveKit webhook is a server of its own and keeps its 64 KiB.

**Do**
1. One named constant and `bodyLimit` in `app.ts`. Correct the comment at `REQUEST_TIMEOUT_MS`, which names the 1 MiB.
2. The answer stays the one for a request that cannot be taken in: 413 with `{ "error": "bad_request" }`. The app knows it already (`apps/mobile/src/api/errors.ts`). The log line carries the status and the fixed code, never anything of the body.
3. One sentence in the backend README where REST is described.

**Tests**
- 16,384 bytes reach the route; 16,385 give 413, with a length and chunked without one. No handler, no database query and no rate limit was used for the 413.
- The largest valid message, report and profile, each letter written in the longest form that JSON allows (`\uXXXX`, also as pairs), still pass. Take the lengths from the constants of `@yaarian/shared`, so that a longer text later turns this test red.
- Every route with a body has this limit: read it from the server's own list of routes (`onRoute`), not from a list by hand.
- The webhook still takes 64 KiB and refuses one byte more (the test exists: `webhook-intake.test.ts`; leave it unchanged).

**Look for:** a request of the app that can be larger than 16 KiB (push tokens, consent, call settings, discovery with all filters, spaces that are cut off only later). If you find one, stop and tell me with its size.

**Not here:** other limits, the app, `packages/shared/**`, the socket for events, anything about files.

**Limits.** At most 120 added lines. Not critical, but `app.ts` serves every route: run the whole of `src/app*.test.ts`, `src/webhook*.test.ts`, every test that names `bodyLimit`, 413 or `REQUEST_TIMEOUT_MS`, `src/lock-sites*.test.ts`, typecheck and lint. I run the whole server suite.

**Order.** Read-back in five lines, then stop for my go. Red tests in a commit of their own, then the change. Planted faults: limit at 1 MiB; limit at 8 KiB; limit set on one route only. Push with `git push origin agent/T-056-x1-body-limit` (never `-u`). Pull request text in your scratch. No `shipctl report`.
