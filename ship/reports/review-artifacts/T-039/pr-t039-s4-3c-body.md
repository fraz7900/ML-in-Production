Part of T-039 S4.3 (small follow-up after #202 was merged as `50b8f35e`).

## Scope
- `projects/yaarian/scripts/phone-test-livekit.sh`:
  - `json_quote` now fails with exit 1 and `"ERROR: Could not run node."` instead of leaking exit 127 when `node` is missing.
  - `check_env_config` redirects `node` stderr to `/dev/null` so non-JSON env output is not printed.
- `projects/yaarian/scripts/e2e-media.ts`:
  - `checkActiveSide` and `inspectTcpTransport` accept `strictAudioTransport` (default `false`); `assertTcpTransportStable` passes `false` for the first snapshot (`before`) so transient audio entries reported before their transport are tolerated, and `true` for the final snapshot (`after`) so audio with traffic on an unverified/missing transport or on a side with no transport fails the proof. (Pre-existing gap left as-is: with two transports on one side, bytes are summed per side rather than per transport; all recorded LiveKit runs have one transport, `T01`.)
  - `CheckedSide` tracks `allPairIds` (all `candidatePair` IDs listed in stats, not just active ones), and `assertTcpTransportStable` treats a pair as retired only when it is absent from `end.allPairIds`, so losing nomination while still listed cannot look like retirement.
  - `assertTonesHeard` rejects empty result lists as well as any rejected receiver.
  - Extracted `verifyPostToneStats(results, statsBefore, readStatsAfter, expectedPort)` which runs `assertTonesHeard(results)` **before** calling `readStatsAfter()` (preserving the original order so a connection dropped during the tones still exits 2 with `"generated audio did not reach both LiveKit peers"` instead of exit 1), and called it from `verifyLiveKitMedia`.
- Tests (`projects/yaarian/scripts/e2e-media-tcp.test.ts`, `projects/yaarian/scripts/test-support/fake-rtc/`, and `projects/yaarian/apps/mobile/__tests__/phoneTestLiveKit.test.ts`):
  - Per-side audio comparison for sent and received shortfalls individually.
  - Pair growth in both directions even when the audio delta is below the 256 B skew tolerance.
  - Retired-pair selected TCP pair growth in both directions.
  - `verifyPostToneStats` rejects empty results and receiver failures before invoking `readStatsAfter`.
  - Live-flow test using `scripts/test-support/fake-rtc` double: `good` exits 0 with two `TCP_CHECK` lines; `silent` and `lost` exit 2 with `"generated audio did not reach both LiveKit peers"` (not exit 1 / `getRtcStats requires a connected room`).
  - Final-look unverified/missing/empty-side audio traffic rejected in both directions (`outboundRtp` and `inboundRtp`); zero-byte/zero-packet entry without `transportId` accepted; first-look transient unverified audio tolerated.
  - Un-nominated pair still listed in final stats does not look retired.
  - Default lock file path is outside the checkout; two `LIVEKIT_CONFIG` entries are refused; killed `start` keeps the lock held by the fake `docker compose` child so a second `start` exits 3 (waiting until `compose-pid` contains a positive PID before killing the parent).
  - `check` and `stop` exit 1 with `"Could not run node."` when `node` is missing; invalid env JSON is not echoed on stderr.

## Size (`git diff --numstat 50b8f35e..HEAD`)
- `projects/yaarian/scripts/phone-test-livekit.sh`: `+3/-2`
- `projects/yaarian/scripts/e2e-media.ts`: `+61/-12`
- `projects/yaarian/scripts/e2e-media-tcp.test.ts`: `+189/-1`
- `projects/yaarian/apps/mobile/__tests__/phoneTestLiveKit.test.ts`: `+86/-1`
- `projects/yaarian/scripts/test-support/fake-rtc/index.js`: `+103/-0`

## Verified
- `npx tsx --test scripts/e2e-media-tcp.test.ts` (28/28 pass)
- `npm test -w @yaarian/mobile -- --runInBand __tests__/phoneTestLiveKit.test.ts` (16/16 pass)
- Mutation checks: 13/13 initial breakages + 7/7 follow-up breakages (including empty results and removed verdict in the live flow, stats read before tone verdict, received-only/empty-side-sent audio checks, and zero-entry refusal) turned their target test red.
- `npm run typecheck` (pass)
- `npx tsc -p scripts/tsconfig.json --noEmit` (pass)
- `npx eslint` on all changed/new JS/TS files (pass)
- `bash scripts/check.sh` (pass: `uv lock --check`, `uv sync`, `ruff check`, `ruff format --check`, `pre-commit` incl. `detect-secrets`, `mypy`, `check_ship.py`, `test_restack_verify.py` 69/69, pytest 83 passed / 1 skipped, 100.00% coverage)

## Not verified
- No real Docker container, real LiveKit server, or Android phone was run; all checks use the existing fakes, `scripts/test-support/fake-rtc`, and synthetic RTC stats.
