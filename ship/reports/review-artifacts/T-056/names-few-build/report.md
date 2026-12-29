# T-056 names-few: the app reads names a few at a time

Branch `agent/T-056-names-few`, head `85e1ea9b58398533d82e26c3403af4798517b85b` (tests `92590183f`, then the change), from
`0fbbc538a`. Pushed. No PR.

## What changed
- `viewmodel/handleBook.ts` (+41/-12): `HANDLE_READS_AT_ONCE = 4`. Ids wait in an ordered set (a second ask adds nothing).
  Sent reads that are not yet answered are kept in another set; only those sent under `HANDLE_RETRY_MS` ago hold a place,
  so an old read's late answer cannot free a place twice. `close()` empties what waits. A handle or a failure that arrives
  for a queued re-read takes the id out of the queue. Class comment updated.
- `__tests__/handleBookSession.test.ts` (+127/-8). No existing expectation changed. Test helpers only: the fake server
  takes a per-minute limit and can answer held reads one at a time; the hand-answered lookup records the ids.
- 200-people case: the fake server's per-minute limit is raised to 200 (the clock is not advanced).
- A `lookup` that throws at once: **cannot happen with the real client** (`ApiClient.getProfile` is `async`). It is
  handled anyway (the call goes through an async function) and tested.

The diff adds 168 lines, over the brief's "about 150"; most of it is tests.

## Checks (all under the flock, 2 workers)
- Tests first: 11 new tests failed on the old code, 31 existing ones passed.
- Shared build and whole typecheck: exit 0. Whole lint: exit 0.
- All mobile tests: 293 suites, 4273 passed, 10 todo.

## Planted faults (handleBookSession + loaderStore, 53 tests)
| Fault | Failed |
|---|---|
| no limit | 10 |
| place not freed on failure | 4 |
| retry time counted from the asking | 2 |
| old reads count for ever | 5 |
| a late answer frees a place twice | 1 |
| `close()` leaves the waiting ids | 1 |

## Left open
- If 4 reads never answer and no screen asks again, the waiting ids stay "Someone" until a screen asks (as the brief
  rules: no timer).
- Each re-ask after 60 s can put 4 more requests on the wire while the old ones are still open: the 4 limits what counts,
  not the open connections of a server that never answers.
- Not covered by this limit: the asker's name on a practice card (`practice/askerNames.ts`) and the other direct
  `getProfile` calls (`ProfileScreen`, `SignedInApp`). So the sign-in key can have more than 4 profile reads waiting.
- Not tried against a real server or a phone.
- `shipctl report` was not run (the brief asks for this page). Scratch is left in `data/t056-names/` (nothing deleted).
- dcg refused nothing.
