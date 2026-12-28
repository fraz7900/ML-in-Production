# Review of T-052 E6 part 2, slice T1: round 2 (delta)

You are a fresh reviewer; you did not write this and did not review round 1. CRITICAL slice (`consent/**`, `calls/**`, chat): one Opus
and one Astra review at the same head.

- Round-1 head: `8db07ae89f347a52a39a858c05a3db571eba9e9b`. **Head under review: `09bc5e81b64b9492c1df252bdde52e85fc13d47e`**, branch
  `agent/T-052-t1-ended-404`. Base: `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`.
- Two commits: `14c96b68` (red tests), `09bc5e81` (repair).

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md`
Part D, `docs/review-protocol.md`; under `ship/reports/review-artifacts/T-052/`: `e6-t1-review-brief.md` (what the slice is, and what is
decided already), `e6-t1-fix1-brief.md` (the findings and how they were to be repaired), `e6-t1-fix1/pull-request.md` (what the builder
says; do not believe it, check it). The evidence of round 1 is in `e6-t1-review-astra/` and `e6-t1-review-opus/`.

**Your job:** for each of 961, 970 (= 1000), 971, 1001, 972 (= 1002), 973, 974: fixed, not fixed, or fixed with a new fault. Then the
delta itself: did the repair break anything? It is not a second full review; a fault outside the delta is reported as pre-existing or
out-of-diff.

**Look hardest at**
1. **961:** the first snapshot of `POST /v1/calls` no longer runs `checkedFriendship`. In every state (stranger, unknown id, ended,
   blocked, closed, suspended, own suspension, session ended) the reply is the same as before, and nothing waits on a key for a pair that
   has ended. The checks after the probe and under the locks are still there and are still needed.
2. **1001:** `if (!result)` is now 404. Can that line be reached while the call row still exists (a state that is neither live nor
   terminal at that moment, an accept or an expiry in between)? Then the 404 would be wrong.
3. **972:** `consentRow` gives 500. Can a friendship that ENDS or is ERASED during a wait reach one of these places and now give a 500
   instead of a 404? Force it on each route with a real lock. A 500 there would tell the two apart, and it is the state that the erasing
   job will make every day.
4. **`pair_notice`:** the base answered 200 there and saved the switch; it is 500 now and saves nothing. Decided by the orchestrator: a
   missing row on an open friendship is a fault of ours and is loud. Check only that turning consent OFF can never fail on it, and that a
   trigger makes the row for every friendship, also those from before that migration.
5. **970, 971:** the vanishing-call test must be red on the base every time and green on the head every time, also under load. Run it often
   yourself. Is the wait really that of the accept?
6. **The tests:** every case of the round-1 file is still there and no assertion is weaker. `14c96b68` to `09bc5e81` changes no test.

**Faults:** plant at least three of your own in the delta, one at a time, each with a proof that it was loaded (`--no-fsModuleCache`; a red
shows an AssertionError and a count of tests).

**Checks:** `src/t1-ended-pair.test.ts`, `src/auth/suspended.test.ts`, `src/consent*`, `src/consent/**`, `src/calls*`, `src/calls/**`,
`src/lock-sites*.test.ts`, typecheck, lint. The orchestrator runs the whole server suite. At most 2 workers; other work runs on this
machine at the same time. Never the same file twice at once on one database.

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the
end. New ids start at **F-T-052-1090** (Opus) and **F-T-052-1110** (Astra). First the read-back in five lines, then stop and wait for my go.
