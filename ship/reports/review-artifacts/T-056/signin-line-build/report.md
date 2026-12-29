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

## Flood cells, run once at `57fa6b923`, holding both test slots
30 s a window; "without" skips the line in memory (slice 1 alone). The person asks every 100 ms. Load is the 1-minute figure at start and end, on 16 logical processors; it includes this run. No pair differed enough to repeat (largest gap 0.8). Other processes were not sampled during the run. Numbers: `flood-numbers.json`; scripts: `flood.test.as-run.ts`, `flood.config.mjs`, `phones.mjs`, `flood.sh`.

| Cell | Line | Load | Person refused | Median / p95 / worst ms | Crowd refused (503) | Lookups a second | Longest line / pool queue |
|---|---|---|---|---|---|---|---|
| stay 1500, person seen | without | 1.8-1.6 | 0 of 299 | 2 / 5 / 204 | 0 | 1,500 | - / 310 |
| | with | 1.6-2.0 | 0 of 299 | 2 / 3 / 10 | 0 | 1,500 | 38 / 0 |
| stay 3000, person seen | without | 2.0-2.6 | 7 of 299 | 2,497 / 2,501 / 2,510 | 7,036 (8 %) | 2,553 | - / 7,539 |
| | with | 2.6-2.6 | 0 of 299 | 2 / 3 / 8 | 18,717 (21 %) | 2,369 | 202 / 0 |
| stay 1500, person not seen | without | 2.6-2.5 | 0 of 299 | 2 / 4 / 13 | 0 | 1,500 | - / 19 |
| | with | 2.5-2.4 | 0 of 299 | 2 / 3 / 8 | 0 | 1,500 | 24 / 0 |
| stay 3000, person not seen | without | 2.4-2.4 | 7 of 299 | 2,240 / 2,502 / 2,525 | 6,674 (7 %) | 2,564 | - / 7,555 |
| | with | 2.4-3.2 | 1 of 299 | 2 / 3 / 162 | 17,926 (20 %) | 2,396 | 202 / 0 |
| 20 real keys stay 3000 | without | 3.0-3.2 | 42 of 299 | 2,500 / 2,504 / 2,513 | 29,163 (32 %) | 1,872 | - / 7,723 |
| | with | 3.2-3.2 | 0 of 300 | 76 / 105 / 140 | 28,946 (32 %) | 2,026 | 323 / 0 |
| leave 3000 (control) | without | 3.2-2.7 | 0 of 299 | 3 / 5 / 25 | - | 956 | - / 10 |
| | with | 2.7-2.5 | 0 of 299 | 3 / 5 / 10 | - | 998 | 24 / 0 |

The person's first 200 was the first try in all 12 windows.

**Against the memo's expectation for option E**
- Person known: 0 refusals expected, **0 measured** at 1500 and 3000. At 3000 the reply fell from 2.5 s to 2 ms.
- 20 real keys: the memo expected the crowd of real keys to be bounded (about 0.15 s of waiting for the person). Measured p95 105 ms, worst 140 ms, no refusal.
- Leave control: no difference, as expected.
- Person not seen: the memo expected about 1 in 3 tries to succeed. **This cell does not test that.** The person's first try succeeded, which made the key known, so each window holds one first request only. The 1 refusal with the line came from a later try; which one, and why, was not recorded.
- This computer answered about 2,500 lookups a second without the line; the memo assumed 1,060. So 3,000 a second was only about 1.2 times what the server can do, far milder than the memo's case.

**Where the line does not help**
- **A key the server has not seen** (new account, or the first request after a restart) is worse off in the 3000 cells: the crowd, which is all unknown keys, was refused **20-21 % with the line and 7-8 % without**. That is the refusal an unknown key met, inferred from the crowd, not measured on a person. Without the line it waited up to 2.5 s instead; in a flood longer than 30 s its refusals would likely rise (not measured).
- The line answered about 7 % fewer lookups a second in the two unknown-key cells at 3000.
- With a flood below what the server can do (1500), nothing is gained in refusals: there were none either way.
- A crowd of real keys is refused as often as before (32 %); only the other known person gains.
- It saves no log lines: still about one a request.
- The loop delay p99 (about 11-13 ms without, 6 ms with, at 3000) and all the figures above are from one run on this computer, with no network; the real server must be measured.

## Open
- **Not covered by the line** (memo section 5): a first request in a flood competes with the crowd; a flood beyond what Node answers.
- **After a server restart** no key is known until it has signed in again.
- **Requests already waiting in front** keep their place when their key is refused.

## Rules
No dcg refusal, no deletion, nothing installed, no PR, no push to `main`. Own database only, on port 5433; `yaarian_t056sl_test` dropped after the flood cells.
