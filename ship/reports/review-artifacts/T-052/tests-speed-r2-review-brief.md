# Review brief, round 2 (delta): T-052, tests that go red only because the machine is slow

You are a fresh reviewer; you did not write this and did not review round 1. **Head** `170d4a30f1fb111efec39d30fe9d11315b234200` on `agent/T-052-tests-speed`. **Base of the slice** main
`92439e08e825c68b55fb8ca9a276933ed88931bf`; **round 1 was at** `6526c6aa72fd03f8497a26fc556c8168f584a650` (FAIL, T-052.130). The delta is two commits, 57 added and 18 removed lines, five test files.

Read first (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D. Then, beside this file: `tests-speed-review-brief.md`
(what the slice is for), `tests-speed-r1-opus/result.json` (the findings of round 1), `tests-speed-fix1-brief.md` (what was asked), `tests-speed-fix1/` (the builder's logs, `plant.mjs`).

**The rule:** no assertion is dropped or made weaker, and that holds for every try, also one that is thrown away.

## What to answer
1. Is each finding of round 1 closed at the head? 1760 and 1761 (MAJOR), 1762, 1763, 1765, 1766 (MINOR). 1764 was accepted as it is. Give one line for each, with your own proof for the two MAJOR ones:
   plant the faults of round 1 again, and at least two different ones for each test that tries again.
2. `calls-keyed-lockcall.test.ts`, "V's v3 GET completes at its own commit":
   - A try is thrown away only when V needed 250 ms or more, an idle request sent at once afterwards did too, and F's revoke ended with 503. Is there a coupling of V to F that makes the twin
     slow as well, so that it passes? (A real wait for F ends with F's revoke, so the twin should not see it. Is that so for each way of waiting you can think of, also a wait that is only sometimes there?)
   - The first commit of the fix counted the twin's releases wrongly; the second repaired it. Can the count still be wrong in the second or a later try (listeners stay on the pools)?
   - "V slow and its twin not: red" is my decision. Say how often you think an innocent run would meet it.
3. `staff/command.test.ts`: is `nothingDone` asked for in every try that did not reach the COMMIT, and never in one that did? Can the look at the row be early (the transaction still going on)?
4. `staff/codes.test.ts`: 25 s against the server's 30 s. `build.test.ts`: does a failed build still end the run red and leave nothing behind (database, folder, process)?
5. Anything new that the delta broke.

**Run:** the five changed files, `src/staff`, `src/admission*`; lint. I run the whole suite and typecheck myself. Database: your own, name `yaarian_t052spo2_test` (the guard makes `yaarian_t052spo2_guard_test`), on
the fast server: `DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian` in front of each vitest command, run from `projects/yaarian/services/backend`
(`../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2`). **First test run not before 10:18; one run at a time.** Drop both databases at the end.

Finding ids: F-T-052-1840 to 1859. Scratch: `data/t052-sp-r2/` at the TOP of your worktree (make it with a command of its own); your `result.json` goes there. Old copies of test files stay in the scratch, never under `src/`.

**Findings, form of the report, work rules:** `e6-s1-review-brief.md` from "**Findings:**" on. A new log file name written out each time; no variable in a redirect; no loops with log names.
This is a delta review: be short. Read-back in five lines, then go on without waiting.
