Part of T-039 S4.3 (small follow-up after #202 was merged as `50b8f35e`).

## Scope
- `projects/yaarian/scripts/phone-test-livekit.sh`:
  - `json_quote` now fails with exit 1 and `"ERROR: Could not run node."` instead of leaking exit 127 when `node` is missing.
  - `check_env_config` redirects `node` stderr to `/dev/null` so non-JSON env output is not printed.
- `projects/yaarian/scripts/e2e-media.ts`:
  - `checkActiveSide` and `inspectTcpTransport` accept `strictAudioTransport` (default `false`); `assertTcpTransportStable` passes `false` for the first snapshot (`before`) so transient audio entries reported before their transport are tolerated, and `true` for the final snapshot (`after`) so audio with bytes/packets on an unverified/missing transport or on a side with no transport fails the proof.
  - `CheckedSide` tracks `allPairIds` (all `candidatePair` IDs listed in stats, not just active ones), and `assertTcpTransportStable` treats a pair as retired only when it is absent from `end.allPairIds`, so losing nomination while still listed cannot look like retirement.
  - Extracted `verifyPostToneStats` calling `assertTonesHeard` before `assertTcpTransportStable`, and called it from `verifyLiveKitMedia`.
- Tests (`projects/yaarian/scripts/e2e-media-tcp.test.ts` and `projects/yaarian/apps/mobile/__tests__/phoneTestLiveKit.test.ts`):
  - Per-side audio comparison for sent and received shortfalls individually.
  - Pair growth in both directions even when the audio delta is below the 256 B skew tolerance.
  - Retired-pair selected TCP pair growth in both directions.
  - `verifyPostToneStats` rejects when any receiver fails even with valid TCP stats.
  - Final-look unverified/missing/empty-side audio traffic rejected; first-look transient unverified audio tolerated.
  - Un-nominated pair still listed in final stats does not look retired.
  - Default lock file path is outside the checkout; two `LIVEKIT_CONFIG` entries are refused; killed `start` keeps the lock held by the fake `docker compose` child so a second `start` exits 3 (fake `docker` and temp lock file only).
  - `check` and `stop` exit 1 with `"Could not run node."` when `node` is missing; invalid env JSON is not echoed on stderr.

## Size
- `git diff --stat 50b8f35e..HEAD`: 4 files changed, 248 insertions(+), 15 deletions(-)
- Source: `phone-test-livekit.sh` (+3/-2), `e2e-media.ts` (+54/-12)
- Tests: `e2e-media-tcp.test.ts` (+108/-1), `phoneTestLiveKit.test.ts` (+82/-1)

## Verified
- `npx tsx --test scripts/e2e-media-tcp.test.ts` (27/27 pass)
- `npm test -w @yaarian/mobile -- --runInBand __tests__/phoneTestLiveKit.test.ts` (16/16 pass)
- Mutation checks: 13/13 intentional breakages turned their target test red (8 in `e2e-media.ts`, 5 in `phone-test-livekit.sh`).
- `npm run typecheck` (pass)
- `npx tsc -p scripts/tsconfig.json --noEmit` (pass)
- `npm run lint` and `npx eslint apps/mobile/__tests__/phoneTestLiveKit.test.ts` (pass)
- `bash scripts/check.sh` (pass: `uv lock --check`, `uv sync`, `ruff check`, `ruff format --check`, `pre-commit` incl. `detect-secrets`, `mypy`, `check_ship.py`, `test_restack_verify.py` 69/69, pytest 83 passed / 1 skipped, 100.00% coverage)

## Not verified
- No real Docker container, real LiveKit server, or Android phone was run; all checks use the existing fakes and synthetic RTC stats.
