# T-052 T1, fix pass 1

Branch `agent/T-052-t1-ended-404`, head `8db07ae89f347a52a39a858c05a3db571eba9e9b`, base `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`.
Both reviews of round 1 are FAIL (records T-052.87 Astra, T-052.88 Opus). Neither found a new blocking fault in the production code;
two of the MAJORs are about tests, one is an old fault next to your change. The evidence is in the main checkout under
`ship/reports/review-artifacts/T-052/e6-t1-review-astra/` and `e6-t1-review-opus/` (read only).

The work rules are those of section "Both" of `e6-s1-t1-brief.md`. T3 stays as it is on its own branch until this is pushed.

## Order

1. `git switch agent/T-052-t1-ended-404`. Your T3 commits are pushed; check that `git status` shows nothing of yours first.
2. Red first: a commit with the reproductions of 961, 970, 1001, 972 and 973 as tests. Each is red for its own reason (an AssertionError
   and a test count). 961 already has its red test (`src/auth/suspended.test.ts`, case `calls/routes.ts#2`): do not change that file.
   For 973, if a new test is green at once because the code is right, prove it with the planted fault instead and say so.
3. The repair, green without touching the tests again.
4. Push. Then merge this branch into `agent/T-052-t3-room-without-call` (a normal merge, no rebase), run T3's own tests, the T1 tests and
   `suspended.test.ts` there, and push that too.

## Findings to repair

| Id | Severity | What to do |
|---|---|---|
| F-T-052-961 | MAJOR | In `POST /v1/calls` (`calls/routes.ts`), take out only the `checkedFriendship(...)` call inside the first `snapshot(pool, ...)`. `decideRing` gives the same 404 and 401 in one statement. Keep the check after the probe and the checks under the lock. Both reviewers tried it: `suspended.test.ts` 122 of 122, T1 34 of 34. |
| F-T-052-970 = 1000 | MAJOR | "accept answers 404 when the call vanishes during the wait" goes on as soon as ANY session waits on the holder, and that is often the ring's own delivery (`deliverRing` takes the same pair key). On the base it is green in 12 of 25 runs. Wait for the accept itself: let the delivery finish before the lock is taken, or recognise the accept's own backend. Do not use a fixed sleep as the proof. |
| F-T-052-971 | MINOR | `withoutWait` counts a foreign waiter for the same reason, so right code is sometimes red. Same repair. |
| F-T-052-1001 | MAJOR, pre-existing | A call that is deleted while the last `terminalAction` waits for its row gets 409. Terminal states never change back, so an empty result there means the row is gone: answer 404 `not_found`. A cancelled call that is still there keeps its 409. Reproduction: `e6-t1-review-astra/terminal.ts`. Write the test so that it does not patch `pg.Client.prototype` if you can force the same order with locks alone; if you cannot, the patch is accepted and is put back in `finally`. |
| F-T-052-972 = 1002 | MINOR | A consent row that is missing on a friendship that is still OPEN is a fault of ours and must be loud again: a server error (500 `internal`) as on the base, not a quiet 404. Places: `consent/ordering.ts` (`loadOrderedConsent` and the UPDATE in `decideOrderedConsent`), `consent/v3.ts` (`ownGeneration`, `mintFacts`, `confirmOrdered`), `consent/routes.ts` (`pair_notice`). A friendship that has ended or is gone keeps its 404. One small helper for all of them is better than six copies. It is decided from the friendship row as it is read under the lock, so no new wait and no new lock. |
| F-T-052-973 | MINOR | Add tests for the catch in `reconcileAcceptedCalls` (a call that vanished is passed over, the NEXT one is handled, any other error is still thrown) and for the two new exits of `lockCall`. The reviewer's probes P2 and P4 and the faults `catchGone`, `catchAll`, `own404` in `e6-t1-review-opus/` show how. A line in the log for a passed-over call: only if a fixed-code log without ids already exists for the loop; otherwise leave it out. |
| F-T-052-974 | MINOR | The eight "S4 clears consent" cases are green on the base and do not reach the changed consent reads. Keep them, and give them a name that says what they prove (the check under the lock refuses the ended friendship first). |

## Proof

- The vanishing-call test 25 times on the base code: always red, for the 409. 25 times on your head: always green. Put a second load
  beside it for some of the runs (for example the T1 file in another database of yours).
- Planted faults one by one, `--no-fsModuleCache`, with a mark that proves loading: 961 put back; `if (!live)` in `lockCall` taken out;
  the 409 of 1001 put back; the 404 of 972 put back; `catchGone`; `catchAll`; `own404`. A table: fault, red test, message.
- For 972 one test per route family is enough (v3 GET, v3 PUT, the old PUT for `pair_notice`), each on an open friendship (500) and on an
  ended one (404).
- Then: `src/calls*`, `src/consent*`, `src/consent/**`, `src/auth/**`, `src/safety/**`, `src/lock-sites*`, `src/t1-ended-pair.test.ts`,
  typecheck and lint. At most 2 workers. I run the whole server suite myself.

## Limits

- No change to a test that is in main without my approval. No new package. No contract change (`packages/shared`).
- About 150 changed lines, tests included. If that is not enough, say so; never drop an assertion for it.
- PR text (`data/t052-t1/pull-request.md`, or a new copy in your scratch): correct the row "Can be missing" (972), name 1001 as an old
  fault repaired here, and say which tests are red on the base and which are not.
- Anything that contradicts this brief or the design (`e6-design.md`): stop and ask.
