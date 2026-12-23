# CI time, slice 1: four test files at once (T-047)

Basis: `ci-time.md` in this folder (sections 1, 3, 5, 7). Decision: D-317.
Branch `agent/T-047-ci-workers` from `origin/main`. Read-back first: answer the five lines (goal; larger purpose; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## Why
GitHub gives private repositories a machine with 2 cores. Vitest then runs one backend test file at a time, although the tests mostly wait. The backend suite went from about 4 to about 19 minutes, every minute is billed, and the allowance is used up.

## Build
1. New `projects/yaarian/services/backend/vitest.config.ts`: when `CI` is set, 4 workers; the default limit for tests and hooks 15 s. Without `CI`, the number of workers stays Vitest's own choice, so that nothing changes on this computer except the limit. One comment with the reason. Check that the suite really reads this file however it is started (`npm run test:m1`, `npx vitest run` from the root and from the backend folder) and that nothing else in the monorepo picks it up.
2. The two 2.5 s limits of child processes in `app.test.ts` become 10 s. They are hang limits, not measurements; check that.
3. Nothing else. No `expect` line changes, no `retry`, no `isolate: false`, no skipped or moved test, nothing under `.github/**`, no package.

## Find first, before you change a limit
List every test whose only proof is "ends before Vitest's default limit of 5 s": with 15 s it proves less. For each: file, test, and what would now go unnoticed. If there is one that matters, STOP and tell me; the right answer is an explicit limit in that test.

## Proof
- Vitest's JSON report before and after: the sets of file, test name and status are equal (baseline at 8b8ba26e: 139 files, 1,522 tests, 10 skipped).
- The full backend suite with `CI=1`, bound to 2 cores (`taskset -c 0,1`), twice, and once more with the files in shuffled order. Write down the time and every failure. Run them one after another, in the background with a log. **Ask me before the first one:** another agent may be using the test database.
- The app and shared tests once, unchanged.
- `bash scripts/check.sh`.

## Finish
Push once, when all is green; open NO pull request yet (GitHub starts no checks, D-308). Put the text of the later pull request into `data/pr-ci-s1-body.md`. Finish with a message: head, times, the list from "Find first", open points.
You are in a reused review folder: leave `data/pr205-opus-r1*` alone. Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`. Nobody pushes to `main`.
