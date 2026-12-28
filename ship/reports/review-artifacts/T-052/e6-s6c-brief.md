# T-052 E6 part 2, slice S6c: the guards that the reviews of the erasing steps asked for

**Goal.** The reviews of S2b, S4, S5, T2 and T4 passed, and each named true properties of the code that no test holds. Whoever changes that
code next year must see a red test. This slice adds them, one rule for the lock scan, one small repair and one sentence. It must be in
before `ERASING=all` can be switched on (S6b). **Nothing that a person or the server does changes, except point 6.**

**Base:** as my message says (a head that holds S2b, S4, S5, T2 and T4). Branch `agent/T-052-s6c-guards`.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Parts C and D; the findings named below in
`data/reviews/` or their evidence folders under `ship/reports/review-artifacts/T-052/`; the step files in `src/safety/erase/` with their tests.

## What to build
| # | Finding | What must be red from now on | Ready material |
|---|---|---|---|
| 1 | F-T-052-1321 | the consent step without its limit of one second for the whole call | `e6-s4-r1-opus/gaps.test.ts` |
| 2 | 1322 | the era row taken after the pair keys in the consent step | same |
| 3 | 1400 | the profile step one hour too early or too late: one case on each side of 672 hours, by `closed_at` and by `asked_at` | `e6-s2b-r1-opus/states.probe.ts` |
| 4 | 1401 | a column of `accounts` with the word "emptied" or "reset" in the map that the step leaves as it was: read the row after the step, compare with every such word | |
| 5 | 1361 | `lockErasePair` used anywhere but in `db.ts` and `safety/erase/call-step.ts`, or its statement in `db.ts` other than the exclusive lock on `LEAST, GREATEST`: one rule in `lock-sites.ts`, with the plants of the review | `e6-s5-r1-opus/scan.probe.test.ts` |
| 6 | 1360 | **repair in `call-step.ts`:** after `57014` one more try, in a new transaction, with a batch of 1. What still fails is thrown as today. Red first with the review's R1 | `e6-s5-r1-opus/repeat.probe.test.ts` |
| 7 | 1362 | the last `DELETE` of the call step without its room check, without its count check, or without the limit of one second | `e6-s5-r1-opus/heavy.probe.test.ts` (G1) |
| 8 | 1480 | the four properties of the staff question | `e6-t4-r1-opus/gaps.test.ts` |
| 9 | 1482 | not a new test: the helper `erase()` in `asked-erased.test.ts` tries the step a second time when the first ran out of time | |
| 10 | 1300 | the test of a deletion during a ringing call waits for the ring's own delivery first, as `t1-ended-pair.test.ts` does | `e6-t2-r1-astra/` |
| 11 | 1481 | README, one sentence for staff: somebody who deleted their account and comes back gets a **linked** code, else the old and the new account are not known as one | |

Take the ready tests over as they are where they fit; make names and helpers match the file they go into. A probe that only prints is not a
test. A test that needs a big number of rows must stay under ten seconds here; else make the limit an argument of the test, not of the server.

At most 380 added lines. If it is more: leave out 10, then 4, and say so. Critical areas: `safety/**` and the staff tests.

## Proof
For every row of the table: the fault it was found with, planted alone, loaded for certain (`--no-fsModuleCache`), red with an AssertionError
where the finding does not say otherwise, green without it. One table: finding, fault, red test, message. No older assertion is changed;
if one must be, stop and ask.

**Checks:** `src/safety/**`, `src/staff/**`, `src/consent*`, `src/calls/**`, `src/lock-sites*.test.ts`, the tests that read the README,
typecheck, lint. No full run: I do that.

## Work rules
Section "Both" of `ship/reports/review-artifacts/T-052/e6-s1-t1-brief.md`, with these differences: scratch `data/t052-s6c/`; databases
`yaarian_t052s6c_test` and, made by the guard, `yaarian_t052s6c_guard_test`, both dropped at the end, each with one plain command, everything
written out; the trailer as my message says; `git push origin agent/T-052-s6c-guards` without `-u`. Every log gets a new file name, written
out: never a redirect onto a file that exists, never a variable in one. No migration.

**First** the read-back in five lines and, in at most 12 lines, what is unclear, with your recommendation. Then stop and wait for my go.
