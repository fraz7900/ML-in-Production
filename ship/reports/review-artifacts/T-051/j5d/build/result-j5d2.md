# j5d2 result (T-051, 2026-12-27)

Commit `495b8c44cc688b9a0f67636b52e8d73a5855b4a6` on `agent/T-051-j5c-all` (parent `7b086685`), pushed once, not forced.
Two files (+6 -3), nothing under `src/`. No log files were written (orchestrator's change to the brief).

## Change
- `scripts/e2e-consent-call.ts`, `befriend`: the accept reply is read as `FriendRequestAnswer`; its `friendship.id` must equal
  the id that both lists show. Nothing further on in the script was out of date.
- `apps/mobile/e2e/practice.e2e.ts`, sign-out test: asks the server with its own `ApiClient` holding ALICE's token. The
  expected answer is still `"cancelled"`.

## Runs (local Node v24.21.0), from `projects/yaarian`
| Run | Exit | Decisive lines |
|---|---|---|
| Red proof, `e2e-consent-call` | 1 | `POST response (200): response failed strict schema validation`, in `befriend` |
| Red proof, `e2e-practice-app` | 1 | `sign-out while waiting ...` / `ApiError: network`; 1 failed, 7 passed |
| `npm run build:shared` | 0 | |
| `tsc -p scripts/tsconfig.json` | 0 | no output |
| `e2e-smoke` | 0 | 8 pass, 0 fail |
| `e2e-consent-call` (final text) | 0 | 23 `PASS` lines |
| `e2e-practice-call` | 0 | 5 `PASS` lines |
| `e2e-practice-app` (final text) | 0 | 8 of 8 jest tests; `PASS no live call is left in the database` |
| `e2e-deletion-app` | 0 | 6 of 6 jest tests; `PASS no live call is left in the database` |
| Fault (a): friendship id compared with `randomUUID()` | 1 | `the accept answer names another friendship than the lists` |
| Fault (b): `await a.signOut()` left out | 1 | `not within 10000 ms: the card is gone`; 1 failed, 7 passed |
| `npm run typecheck` | 0 | |
| `npm run lint` (final text) | 0 | |

## Notes
- Fault (b) is red at the line that waits for the card, before the new query is reached. So it does not test the new line itself.
- My first Edit to take out fault (a) did not apply (a space differed). `git diff` showed it; I fixed it, then ran
  `e2e-consent-call`, `tsc -p scripts`, lint and `e2e-practice-app` again before the commit.
- A dcg block (`378021`, `redirect-truncate-root-home`) stopped the first red-proof command; nothing ran. The orchestrator
  dropped the log files. No allow-once.

## Not run
- `npm run test:e2e` as one chain (the five scripts were run one by one), `test:m1`, `scripts/check.sh`.
- GitHub's check at `495b8c44` has not been looked at.
