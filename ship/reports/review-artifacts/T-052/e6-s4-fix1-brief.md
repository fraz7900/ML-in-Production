# T-052 E6 part 2, S4, fix pass 1: the consent step must not commit half its last act

Read first (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part C;
in `ship/reports/review-artifacts/T-052/`: `e6-s4-brief.md` (what the slice is), `e6-s4-r1-astra/review.md`, `result.json` and `review.inc`
(the reproductions), and the work rules in the section "Both" of `e6-s1-t1-brief.md`.

- Branch `agent/T-052-s4-consent-step`, head now `fada9b4e725cb9d490c8f169477f31b415619ee1`. Base of the slice
  `e154f96b9ea280a0b72c0dc56bebda8e5815f3e8`.
- Files: only `src/safety/erase/consent-step.ts` and `src/safety/erase/consent-step.test.ts` (in `projects/yaarian/services/backend`).
- Nothing calls the step yet; it stays so.

## What is wrong
Every statement of the step asks again whether the pair is due, with the clock of that statement. If the database clock goes back between two
statements of the one transaction, the later ones delete nothing, but the step still commits and answers `erased` or `nothing_left`.

## What to do
1. **F-T-052-1340 (MAJOR).** Before the step answers `erased` or `nothing_left`, it asks in the same transaction, under the same keys, whether
   anything of the pair is left (`consentEraseWorkSql`). If so, it throws, so that the whole transaction rolls back, and the caller gets
   `not_due`. The call step (`call-step.ts` at `938cfa68522051c42415e83771f3d740f80777a6`, class `Recheck`) does the same: use that shape.
   - Keep the due question in every statement as it is. The final question must not ask "due": it asks what is there.
   - "There is no friendship row" stays `nothing_left`.
   - A clock that goes back and forward again can also end in an error of a foreign key (writers kept, owners deleted). That already rolls
     everything back and throws; leave it, and say so in one line of the report if your tests meet it.
   - Update the comment above the function if a word of it is no longer true.
2. **F-T-052-1342 (MINOR).** `consentEraseWorkSql("t")` clashes with its inner alias. Give the inner table a name that no caller will use.
3. **F-T-052-1341 (MINOR).** The test helper `chained` accepts any chain of waiting connections in the database. Tie it to the holder and to the
   two sessions of the test, so that a strange chain does not count. No assertion of an older test gets weaker.

## Tests
- First commit: the four clock cases, the alias case and the strange chain, as red tests, red for the right reason (an `AssertionError`, with a
  count of tests). Take them from `review.inc`, but write them in the style of the file: typed, no output to the terminal, short.
- Add one case that the reviewer has not: the clock goes back DURING a batch step (before the operations, before the writers).
- Second commit: the repair. Green with the tests unchanged.
- Plant three faults, one at a time, in memory (`--no-fsModuleCache`, with a mark that proves they are loaded): the final question left out; the
  final question asked together with "due"; `not_due` answered without rolling back. Each must be red.
- Run `src/safety/erase`, `src/consent`, `src/lock-sites*.test.ts`, typecheck and lint. I run the whole suite myself.
- At most 90 added lines together. If it needs more, stop and tell me.

## Finish
Commit, `git push origin agent/T-052-s4-consent-step`, drop your two test databases (one plain command each, names written out; a drop can take
minutes). Leave the scratch folder until I copied it. Report: the full head, the table of faults, each changed older line, what was not run.
