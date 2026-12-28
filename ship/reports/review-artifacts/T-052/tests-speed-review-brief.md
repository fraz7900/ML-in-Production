# Review brief: T-052, tests that go red only because the machine is slow

You are a fresh reviewer; you did not write this. **Head** `6526c6aa72fd03f8497a26fc556c8168f584a650` on `agent/T-052-tests-speed`, **base** main `92439e08e825c68b55fb8ca9a276933ed88931bf`. 149 added and
44 removed lines, nine test and helper files, no product code. What was asked: `tests-speed-brief.md` (six tests), and later two more by message: `staff/k3c1b.test.ts`
(the ringing event that came after a fixed 200 ms) and `calls-keyed-lockcall.test.ts` ("V's v3 GET completes at its own commit": F's parked revoke had given up after its 1 s).

Read first (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D.

**Why it matters.** A test made patient can become a test that sees nothing. One of these guards a privacy rule (nobody can tell from the time of an answer
what a friend is doing), others guard "a decision is never reported wrongly".

## Try to break these
1. For each of the eight: a real fault of the program that the OLD test caught and the NEW one lets through. Above all the ones that try again (up to five times): can
   a fault that shows itself in four of five tries, or only sometimes, now pass? Is a try thrown away only for the reason that the comment gives?
2. `calls-keyed-lockcall.test.ts`: the mint is now parked before F's revoke. Is it still the situation the test is named for? Plant a coupling that makes V wait for F.
3. `staff/rest.test.ts`: the half second is gone, the rows read are counted instead (more than 4,000, fewer than 200,000). Does the counting see every look of the program?
   What slow query would pass now that failed before? Is the program's own limit of 2 s really in force there?
4. `staff/k3c1b.test.ts`: does the ear hear a second end, an end of the wrong kind, a ring that comes again after the end?
5. Do the longer limits hide a hang? What does a run on GitHub (30 minutes for the whole job) do if a clean-up hangs for 14 minutes?
6. The changed helper `test-call-ends.ts`: every other user of it is unchanged.

**Run:** the eight files (`src/staff/{rest,codes,command,k3c1b}.test.ts`, `src/admission.test.ts`, `src/consent-ordering-migration.test.ts`, `src/build.test.ts`,
`src/calls-keyed-lockcall.test.ts`), the other users of the helper, typecheck, lint. I run the whole suite myself. At least four faults of your own, not the builder's.

**Findings, form of the report, work rules:** `e6-s1-review-brief.md` from "**Findings:**" on. A new log file name written out each time; no variable in a redirect; no loops with
log names. Read-back in five lines, then go on without waiting.
