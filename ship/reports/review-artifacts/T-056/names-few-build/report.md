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

## Fix pass 1 (from `85e1ea9b5`; head `2ad50d7c60a9393b996846f380210ff126c4e945`)
- F-T-056-760: a read on its way holds its place until the wall clock OR the elapsed clock (`performance.now()`, a
  constructor parameter) says 60 s passed; a negative difference never counts. The same rule decides a re-read of an
  unanswered id. After a passing failure nothing changed.
- F-T-056-750: only a handle or a definite refusal takes a waiting id out of the queue. **One test expectation changed,
  as the brief decides:** the "network failure" case of "does not send a waiting re-read after ..." is now its own test,
  "sends a waiting re-read in its turn, once, ...".
- F-T-056-751: tests with the clock set back 1 s and 1 h. F-T-056-761: the two Requests screen tests give each person a
  name of their own and answer newest first. **761 is green on the unchanged code.**
- F-T-056-752: class comment rewritten, same number of lines, shorter, no line over 120.
- Tests first: 4 failed, 41 passed on `85e1ea9b5`'s code. After: typecheck and whole lint exit 0; all mobile tests 293 suites,
  4276 passed, 10 todo.
- Added lines in this pass: 86 (25 code, 61 tests), over the brief's "about 50".
- Faults (handleBookSession + loaderStore, 56 tests), failed: negative wall time counts as passed 3; only the wall clock 3;
  only the elapsed clock 14; passing failure drops the waiting id 1; every id gets the first name 2; no limit 12; place
  not freed on failure 4; retry time from the asking 4; old reads count for ever 6; late answer frees twice 2; `close()`
  leaves the waiting ids 1.

## Narrow pass after round 2 (D-621, from `2ad50d7c6`; head `131b8f03da3a09a56dfa59078c231372b898ac87`)
- F-T-056-775: each time the book looks (a `request` or a read that ends), a read found old leaves the set that holds places,
  for good; its id may be asked for again when a screen asks, also after the clock was put right. Its late answer still
  counts. The rule for failed reads is unchanged. No timer. If the clock jumps and is put right with no look in between,
  the book never saw the read as old and it keeps its place.
- F-T-056-770 (test only): a second id now waits behind the re-read and the order of sends is checked. **Green on the old code.**
- F-T-056-771: unchanged, accepted.
- Class comment: same number of lines, none over 120. Added lines in this pass: 49 (11 product file, 38 tests), "about 40" asked.
- Tests first: the 2 tests for 775 failed, 45 passed. After: typecheck and whole lint exit 0; all mobile tests 293 suites,
  4278 passed, 10 todo.
- Faults (58 tests), failed: negative wall time counts as passed 4; only the wall clock 3; only the elapsed clock 16;
  passing failure drops the waiting id 1; every id gets the first name 2; no limit 13; place not freed on failure 4; retry
  time from the asking 2; old reads count for ever 8; late answer frees twice 4; old read gets its place back 2; no place
  back but cannot be asked again 2; re-read goes last 1; `close()` leaves the waiting ids 1.

## Last repair (D-623, from `131b8f03d`; head `5028b58ba70a4b5abbb81a1b0fa778517c97f1ae`)
- F-T-056-775, the rest: one loop (`letOldReadsGo`) is now the only place that looks at the clocks for reads on their way.
  It runs once at the start of `request()` and once when a read ends, before `send()`. A read on its way may be asked for
  again exactly when it has left the set that holds places. The rule for failed reads is unchanged. The note in the pass
  above about a jump with no look in between still holds.
- F-T-056-790 (test only): old reads are let go also when a read ends. **Green on the old code.**
- Class comment unchanged (still true). The comments on the two methods are new.
- This pass: 26 added / 10 removed in the product file (with the `SentRead` type and comments, over "about 5"), 31 test
  lines.
- Tests first: the 2 cases for 775 failed, 48 passed. After: typecheck and whole lint exit 0; all mobile tests 293 suites,
  4281 passed, 10 todo.
- Faults (61 tests), failed: lets go only in `request()` 1; only when a read ends 21; `mayReadAgain` asks the clock for a
  read on its way 4; old read gets its place back 5; no place back but cannot be asked again 16; re-read goes last 1;
  negative wall time counts as passed 7; only the wall clock 3; only the elapsed clock 19; passing failure drops the
  waiting id 1; every id gets the first name 2; no limit 15; place not freed on failure 4; retry time from the asking 2;
  old reads count for ever 22; late answer frees twice 4; `close()` leaves the waiting ids 1.

## Left open (the first sections describe head `85e1ea9b5`)
- If 4 reads never answer and no screen asks again, the waiting ids stay "Someone" until a screen asks (as the brief
  rules: no timer).
- Each re-ask after 60 s can put 4 more requests on the wire while the old ones are still open: the 4 limits what counts,
  not the open connections of a server that never answers.
- Not covered by this limit: the asker's name on a practice card (`practice/askerNames.ts`) and the other direct
  `getProfile` calls (`ProfileScreen`, `SignedInApp`). So the sign-in key can have more than 4 profile reads waiting.
- Not tried against a real server or a phone.
- `shipctl report` was not run (the brief asks for this page). Scratch is left in `data/t056-names/` (nothing deleted).
- dcg refused nothing.
