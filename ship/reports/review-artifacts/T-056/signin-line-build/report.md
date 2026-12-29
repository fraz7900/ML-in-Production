# T-056 the waiting line in front of the sign-in (D-613, D-614, D-616), 2026-12-29

Builder: Sonnet 5.6. Two slices, the second on top of the first.

| Slice | Branch | Head | Commits | Added lines |
|---|---|---|---|---|
| 1 | `agent/T-056-signin-end`, on `75a45038d19d` | `4a46a2707b799471a6394510edcd3fbbc0f29f50` | `babfb8611` tests, `4a46a2707` rule | 115 (3 product, 112 tests) |
| 2 | `agent/T-056-signin-line`, slice 1 merged in | `57fa6b923310c043ff77802f65da9926c1a74db9` | `aec046ebd` tests, `6606e2b5a` line, `57fa6b923` merge | 501 over slice 1 |

Both pushed. No package, migration, contract or app change.

## What was built
- **Slice 1:** an upgrade to `/v1/events` whose phone ends the connection before the answer is closed, so it gives up its sign-in (F-T-056-690; `app.ts`). Tests for F-T-056-691, 700, 701.
- **Slice 2:** `auth/sign-in-line.ts` in `admitAuthenticated`, the key's hash handed over by `authenticate`; README paragraph with the sentence of F-T-056-702.

**How many at once from one key** (running places are `pool size - 1`, today 2, and are shared by all keys): a known key **18** (2 running, 8 in front, 8 at the back), an unknown key **10** (2 running, 8 at the back). The next is answered 503.

## Checks at both heads
| Head | typecheck | lint | named groups |
|---|---|---|---|
| `4a46a2707` | exit 0 | exit 0 | 22 files, 378 tests passed |
| `57fa6b923` | exit 0 | exit 0 | 23 files, 395 tests passed |

Named groups: `src/auth`, `src/admission`, `consent-v3-session-wait`, `rooms-s4-deadline`, `src/delivery`. Logs: `red.log`, `green.log`, `mutants.log` (excerpts copied from the tool output; `mutants.mjs` repeats the faults).

## Changes to name in review (both accepted by the orchestrator)
- **`status < 500`:** the line forgets a key on any lookup error below 500 (today 401 and 403), not on the numbers by name. `suspended.test.ts` counts every source line naming 401 as a place that answers 401; this line only reads the error.
- **`barred-routes.test.ts`:** asked about 30 routes at once with one key; D-616's 8 places refused most. It now asks one after another. Same claim.
- **`session-gone.test.ts` in slice 2:** the 50 phones that leave in test B now carry 50 unknown keys (one key can hold only 8 places), and the test counts entries into the line, not waiters in the pool. Same claim: the person behind them is answered and only that sign-in is read.

## Signed-in requests one phone sends at once: read from the code, not measured
Files under `apps/mobile/src`.

| Moment | What is sent | At once |
|---|---|---|
| Start | friend list (`SignedInApp.tsx:184`), own profile (`:196`), events socket (`:323`), renewal if due (`session/authController.ts:343`, `:350`) | 4 |
| Socket opens, may overlap the start | friend list again (`SignedInApp.tsx:204`, `:344`), own practice settings (`practice/meeting.ts:61`), practice request list (`practice/answerMachine.ts:320`), one more if an own request is waiting (`practice/askMachine.ts:321`) | 3-4, about 9 with the start |
| Return to the app | friend list (`SignedInApp.tsx:216`), practice list (`answerMachine.ts:316`), practice settings (`meeting.ts:67`), renewal if due, waiting request | 6 or fewer |
| 2 s after a return | the open tab's reload (`ChatScreen.tsx:62`, `DiscoveryScreen.tsx:155`, `ProfileScreen.tsx:208`) | 1 |
| Events socket reconnects | the socket, then as "socket opens" plus the tab's reload | about 6 |
| Requests tab | the request list (`RequestsScreen.tsx:43`), then one profile read per person in it, all together (`RequestsScreen.tsx:108`, `viewmodel/handleBook.ts:46`) | up to 200 (`friends.ts:216`) |

The catalog read needs no sign-in. A call read is added only while a call is live. Whether the phone's network layer sends fewer at a time was not checked.

**Must land before the outside test:** the app slice `agent/T-056-names-few` (another agent): names are read at most 4 at a time. Without it, a person with many pending requests sees "Someone" for some, and the app asks again only after 60 s. The 8 places and D-616 stay (orchestrator's decision).

## Open
- **Flood cells:** prepared, not run. `sh data/t056-signin-line/flood.sh` in the builder's worktree, about 7 minutes, slot b, database `yaarian_t056sl_test`. Waits for the orchestrator's word. Tried once at 2 % load, 1 s a window, to see that it runs; those numbers mean nothing.
- **Not covered by the line** (memo section 5): a first request in a flood competes with the crowd; a flood beyond what Node answers.
- **After a server restart** no key is known until it has signed in again.
- **Requests already waiting in front** keep their place when their key is refused.

## Rules
No dcg refusal, no deletion, nothing installed, no PR, no push to `main`. Own database only, on port 5433; kept for the flood cells.
