# State before the rehearsal (2026-12-23, 15:26 EST)

## `docker ps -a`
| id (start) | name | status |
|---|---|---|
| 208e897aee37 | yaarian-phone-test-livekit-1 | Exited (0), about an hour |
| 8c8c9cc2e785 | yaarian-tcp-probe-livekit-1 | Exited (0), 17 h |
| 907996d70016 | yaarian-r2-phone-livekit-1 | Exited (0), 38 h |
| 77c9760078d2 | yaarian-r2-shared-livekit-1 | Exited (0), 38 h |
| 5d3347230d89 | yaarian-review-167-livekit-1 | Exited (0), 40 h |
| abb47c73a302 | yaarian-postgres-1 | Up, healthy; started 2026-12-22T23:26:52Z, 0 restarts |
| c9d2e06fe774 | yaarian-redis-1 | Up, healthy; started 2026-12-22T23:26:53Z, 0 restarts |
| 210fc4216afb | yaarian-livekit-1 | Up, healthy; started 2026-12-22T23:26:53Z, 0 restarts |

Phone-test container: last started 2026-12-23T18:57:40Z, 0 restarts.

## Databases `yaarian_e2e_*`
None.

## Listening
127.0.0.1:5432 and 127.0.0.1:6379. Nothing on 3000, 8081, 17880, 17881.

## Files
- `projects/yaarian/data/phone-call-test.json`: does not exist.
- `projects/yaarian/data/`: `yaarian-debug.apk`, `pr203-opus-r1/`.
- `/tmp/yaarian-phone-test-livekit.lock` and `.lock.owner` (from the earlier run).

## Others at work
vitest runs from `t-039-202-review-opus` and `t-039-202-review-astra` were running.
