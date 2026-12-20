# T-019 slice 1c (PR #98): round-2 Opus delta review

- Reviewed head: 4ea2ba1 (tests 07a33ea), delta base 6af6625. Scope: `git diff 6af6625 4ea2ba1` (webhook.ts, webhook-intake.test.ts).
- Verdict: PASS (gate PASS). One new MINOR finding: F-T-019-1031.

## Checks (from projects/yaarian, after `npm ci --ignore-scripts`)

- `npm run typecheck`: clean. `npm run lint`: clean.
- `YAARIAN_DB_TESTS=1 npm run test:m1`: shared 229/229, backend 184/184.
- `webhook-intake.test.ts` run 3 more times on its own: 28/28 each time.

## Round-1 findings

| ID | Status | Evidence |
|---|---|---|
| F-T-019-1001 | fixed | Probe PROBE-V: correctly signed undecodable bodies (not JSON, `createdAt: "abc"`, int64 overflow) get 400 and one `livekit_event_malformed` each. Mutants F06-F10 are killed. |
| F-T-019-1002 | fixed | New tests cover the 2 s statement timeout (G01 killed) and the 256-byte target cap in bytes (G02, G03 killed). |
| F-T-019-1003 | fixed | Same fix as 1014. The helper now rejects on any connection error (G06, 413 replaced by a reset, is killed). |
| F-T-019-1011 | fixed | The onRoute/onResponse hooks are gone. The privacy test and the new 1011 test assert the exact log lines (G07, H01, H02 killed). |
| F-T-019-1012 | fixed | createdAt stays a bigint end to end: projection, stale comparison (all bigint), stored via `toString()` into `bigint` (migration 014). The values -1, 2^53+1, int64 max and int64 min are stored exactly with one stale count (F19 killed). Out of int64 range, zero and fractions get 400 (PROBE-B). |
| F-T-019-1013 | fixed | Exactly one raw Content-Type line is required; a quoted charset is accepted. A list in one line, an empty parameter, a boundary parameter, a quoted latin1 charset or two lines differing only in case all get 415 (PROBE-C). F16-F18 killed. |
| F-T-019-1014 | fixed | `req.on("error", reject)` and `res.on("error", reject)`. A new test shows that a destroyed connection rejects. |
| F-T-019-1015 | fixed | Raw-body reserialization (G05), the timeout (G01) and byte-length caps (G03, G04) are all killed. |

## Verification fallback (`isSigned`, webhook.ts:92-99, 134)

Each case below ran against three undecodable bodies (PROBE-V). Every case without a valid signature got 401 three
times out of three: no Authorization; `alg: none`; wrong secret; expired 10 s (beyond the 5 s tolerance); no `exp`;
wrong `iss`; no `iss`; `nbf` 60 s ahead; no `sha256`; `sha256` as an array; hex `sha256`; `sha256` of other bytes;
`Bearer ` prefix. Only a valid HS256 or HS512 token, or one expired 3 s (inside the tolerance), got 400. The log
held exactly 9 `livekit_event_malformed` lines and the inbox row count was unchanged.

Oracle and timing:
- The fallback runs only after `receive()` threw, and uses the same key, secret and 5 s tolerance as `receive()`. A
  caller without the secret gets 401 in every case, so the 400/401 split tells it nothing.
- Someone who replays a captured valid token with other bytes already knows the signature is valid. They get 401.
- The extra cost on failure is one more HMAC verify. The 64 KiB body is hashed only when the signature is valid.
- Nothing is stored and nothing besides the fixed code is logged.

## Mutants (s1c-r2-opus-mutate.py), committed tests only

28 mutants, 25 killed. The survivors:
- F05: fallback uses the SDK default 10 s tolerance instead of 5 s. A token expired 6-10 s with an undecodable body
  would get 400 instead of 401. No effect beyond that. Part of F-T-019-1031.
- F11: fallback accepts a token with no `sha256` claim. Room tokens (`rooms/routes.ts:78`) are signed with the same
  key and secret, carry no `sha256`, and are held by clients. With this mutant, a room-token holder who can reach the
  internal listener could post undecodable bytes and get 400 plus a malformed count, instead of 401. Head code
  answers 401 (PROBE-V `no_sha`), but no committed test pins it. This is F-T-019-1031.
- F15: the stale-window past boundary changed from `<` to `<=` (exactly 300 s). This comparison predates the delta,
  and a one-second boundary is hard to test without flakiness. Noted only.

Full output: `s1c-r2-opus-mutants.txt`.

## Privacy test (changed)

- Before: valid, bad-token and wrong-hash requests, then "log non-empty" plus not-contains checks for the secrets.
- After: valid and bad-token requests, a signed stale event and a signed malformed event. The whole log must equal
  `[{error: livekit_event_stale}, {error: livekit_event_malformed}]`, plus the same not-contains checks.
- Exact equality is strictly stronger. The dropped wrong-hash request is still covered: any log line on the 401
  fallback path fails both this test and the 1011 test (mutants H01 and H02 killed).
- No test was deleted. The test count went from 14 to 25 `it` blocks. The only removed lines are the old helper
  fallback and the old privacy-test request and assertion described above.
