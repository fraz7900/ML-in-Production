# T-019 slice 1c (PR #98) Opus second review: results

Reviewed head 6af6625 (base 01434f1, tests-first 21c850b). Reviewer: fresh Opus second reviewer, 2026-12-20.

## Runs (from projects/yaarian, local compose stack, not restarted)

- `npm ci --ignore-scripts`: ok. `npm run typecheck`: clean. `npm run lint`: clean.
- `YAARIAN_DB_TESTS=1 npm run test:m1`: shared 2 files / 229 passed; backend 7 files / 170 passed (exit 0).
- `src/webhook-intake.test.ts` alone: 14 / 14 passed, none skipped.
- `env -u UV_EXCLUDE_NEWER bash scripts/check.sh`: exit 0 (83 passed, 1 gpu skipped, coverage 100%).
- Tests unchanged between 21c850b and 6af6625; no existing test modified or deleted (diff adds files; logging.ts additive).

## Mutation run (`s1c-opus-mutate.py <worktree root>`, mutates rooms/webhook.ts, restores it afterwards)

| Mutant | Result |
|---|---|
| M01 skipAuth=true (signature bypass) | KILLED |
| M02 no ON CONFLICT (idempotency removed) | KILLED |
| M03 conflict updates attempts | SURVIVED (benign in 1c; duplicate semantics are 1d) |
| M04 cap 64 KiB - 1 (off by one) | KILLED |
| M05 cap 64 KiB + 1 (off by one) | KILLED |
| M06 no statement timeout | SURVIVED -> F-T-019-1002 |
| M07 duplicate Authorization allowed | KILLED |
| M08 content-encoding allowed | KILLED |
| M09 non-fatal decoder, no round-trip | KILLED |
| M10 no stale count | KILLED |
| M11 JWT tolerance 300 s | KILLED |
| M12 no 256-byte target cap | SURVIVED -> F-T-019-1002 |
| M13 DB error answers 204 | KILLED |
| M14 any charset accepted | KILLED |
| M15 all event types stored | KILLED |
| M16 stale events dropped | KILLED |
| M17 malformed without count | KILLED |
| M18 no 128-byte event id cap | KILLED |
| M19 stale window 4000 s | KILLED |
| M20 raw error logged via app.log | SURVIVED (equivalent: the logging sanitizer reduces it to `{"error":"internal"}`) |

16 / 20 killed; the two non-equivalent, non-1d survivors are F-T-019-1002.

## Probes (`s1c-opus-probe.test.ts`; copy into `<worktree>/data/<name>/probe/`, then from services/backend
`YAARIAN_DB_TESTS=1 npx vitest run --silent=false --reporter=verbose --dir <that probe dir>`)

- P1/P2 (F-T-019-1001): a correctly signed body that is not JSON (`{not json`), or JSON with `createdAt: "abc"`,
  answers 401 and emits no `livekit_event_malformed` count. Output: `P1 401 P2 401 malformed counts 0`.
- P3: over-limit (64 KiB + 1) chunked bodies get a real HTTP 413 (5/5), so the test helper's reset-to-413 mapping
  (F-T-019-1003) does not mask anything today.
- P4: duplicate Content-Type lines: Node keeps the first (`webhook+json, text/plain` -> 204; reverse -> 415). The
  media type is not signed; no finding.

## Other checks

- Listener unbound: `buildWebhookApp` is imported only by its test; the public app answers 404 on /internal/livekit.
- Verification: SDK 2.20.2 `WebhookReceiver.receive(text, auth, false, 5)` verifies HS256, issuer, required `exp`
  (5 s tolerance) and compares the SHA-256 of the UTF-8 re-encoding of `text`; `decodeExact` ensures that equals the raw
  bytes (BOM kept, invalid UTF-8 rejected).
- Logs: only sanitized `{method, route, status, duration, error}` with fixed codes; framework records at warn or above
  become `{"error":"internal"}`; request logging disabled.
- Migration 014: one new table and a partial index, no change to existing tables; runner applies by filename.
- `pragma: allowlist secret` strings are the compose `--dev` default (`devkey: secret`), a synthetic wrong secret
  and a password-less dead DSN; matches existing usage in config.ts and docker-compose.yml.
- Deferred per design section 7: fail-closed removal on DB error, decision commit before 204, duplicate resume,
  completed-id pruning (1d); header/MIME check against LiveKit v1.14.1, startup rule, binding (1g).
