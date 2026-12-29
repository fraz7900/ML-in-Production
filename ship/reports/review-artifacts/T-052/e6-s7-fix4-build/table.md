# S7 repair 4 (question 92, D-627): finding, repair, fault, message

"Old" = the S7 test files at S7e `f6ddaec04` (`S7_OLD=1`), "new" = the repaired heads. Faults: `faults.config.mjs` here,
planted while loading; nothing under `src/` changed. It runs from a `data/<name>/` folder beside `watch.test.ts`
(and the hour runs use `hour.config.mjs`), both unchanged in `../e6-s7-fix3-build/`. No log files, as the brief says.

The new cases are planted in the chat step and run on the story "empties the opener with the chat at hour 48 ...".

| Finding | Repair | Case | Old | New | Message on new |
| --- | --- | --- | --- | --- | --- |
| F-T-052-2190 = 2200 (S7a) | a second query on a busy connection stops the run, before it is sent; busy is per real connection, from the call until the answer is given back | queued (Astra: DO behind a COMMIT that fails) | green | red | "the watcher cannot follow: a second query on a connection while the first still runs" |
| same | | normal (DO behind a COMMIT that succeeds) | red ("an error after a statement of the same query") | red | the same new words |
| same | | control (SELECT behind a failing COMMIT) | green | **red** | the same new words |
| same | | look (second query during the owed look) | green | red | the same new words |
| same | | twoSelects (two SELECTs at once) | red ("several statements in one query", 2192) | red | the same new words |
| same | | early (given back with a COMMIT under way, taken again) | green | red | the same new words |
| same | | earlyPool (the same, then `pool.query`) | green | red | the same new words |
| F-T-052-2201 (S7b) | exempt only with `s7.moving` AND replica mode | noReplica (`move` without the replica line) | green | red | "moving the time wrote into the journal" |

**control changes on purpose.** The brief says "new-normal and new-control as before". `normal` is red as before;
`control` passed before and now must be red, because it is a second query while the first still runs.

**2192:** point 1 does not mend it: two reads at once are still a false alarm, now under the new words.

Healthy runs: the probe `two` (says every second query on a busy connection) said nothing in the three files (14/14) and
in the model file with seeds 18004 and 777.

## All faults of the table of repair 3, again, at the top
- Red as before: doError, replica, replicaProbe, micro800, micro1, noRequest, noDecline, end, batch, delay, overlap,
  goBack, report, chain, undone, bio, bioTail, savedBar, profileEarly, profileLate, laterClosed, latestEnd,
  usedClosedDeclined, v2confirm, v3confirm.
- Green as before, correct jobs: alias, rolledBack. Watcher, journal and clean-up trials pass, with the words of repair 3.
- One hour early: 5 failed, 8 passed. One hour late: 1 failed, 12 passed. Both as before.

## Checks
- typecheck 0 at all five heads.
- `npm run lint` at the top: 38 errors, all in the untracked `projects/yaarian/data/t041-s7-p3-opus-r2/` (not mine, not
  touched). `eslint . --ignore-pattern "data/**"`: 0.
- Three files 14/14 in 119 s (repair 3: 112 s); seed 18004 3/3 in 75 s, seed 777 3/3 in 70 s (repair 3: 65 s, 65 s).
  The slot is shared; per-file times were not compared.
