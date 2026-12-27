# j5d result (T-051, 2026-12-27)

Commit `7b086685275a2e9bfea6a44a9a19f37912c72576` on `agent/T-051-j5c-all` (parent `b7ad045f`), pushed once, not forced.
One file: `projects/yaarian/scripts/phone-test-gaps.test.ts` (+5 -1).

## Change
- `afterEach` restores `process.env` in place: added keys are deleted, saved values are assigned back.
- Case 2 asserts that its first stop took more than 900 ms (`PHONE_TEST_LOCK_WAIT_SECONDS` = 1).
- No other expected answer changed.

## Checks (local Node v24.21.0)
| Check | Result | Log |
|---|---|---|
| New check, OLD clean-up, stand-in | RED: 10 pass, 3 fail (case 2 "the first stop ended before the lock wait", plus GitHub's two cases) | `red-old-cleanup.txt` |
| Suite with stand-in | 13/13 pass; case 2 takes 3.2 s | `green-standin.txt` |
| Suite plain | 13/13 pass | `green-plain.txt` |
| `phoneCallTest.test.ts` (jest), plain | 2/2 pass | `jest.txt` |
| Same with the stand-in in `NODE_OPTIONS` (extra; not run against the old code) | 2/2 pass | `jest-standin.txt` |
| `npm run typecheck` | exit 0 | `typecheck.txt` |
| `tsc -p scripts/tsconfig.json --noEmit` (extra) | exit 0 | `typecheck-scripts.txt` |
| `npm run lint` | exit 0 | `lint.txt` |

## Open
- GitHub's `yaarian` check at `7b086685` has not been looked at.
- `npm run test:m1` and `scripts/check.sh` were not run (not in the brief's checks).
- Scratch is left in `data/j5d/`. The two older untracked files were not touched.
