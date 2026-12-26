# Probes of the A7g / A7g2 review (T-048, round 1)

Head `33f847da`; "before" is `39e70e17` (a `git archive` in `copies/base/`, not needed to run the head).
Everything is drawn by the real React against a small model of the server. No tracked file is changed: a fault is put
into the source in memory (`faults.js`, `faulty.js`), each with a cache folder of its own, and says `fault <name> put in <file>`.

Run from `projects/yaarian/apps/mobile` (`--reporters=default`, or a green run shows none of its numbers):

    SLICE=a7g ../../node_modules/.bin/jest --config ../../../../data/t048-a7g-opus-r1/jest.config.js --reporters=default --maxWorkers=4 't048-a7g-opus-r1/(old-answer|moments).test'

| File | Asks |
|---|---|
| `old-answer.test.ts` | F-T-048-492 again: an old "suspended" after the lift and a new connection. RED at the head; green before A7g and with `FAULT=fix492` |
| `moments.test.ts` | a suspension 0.5 to 60 s after an opening: when does the person learn it; ten visits of 6 s: how long until live events |
| `hours0-3.test.ts` (`rule.ts`, `phone.ts`) | one hour of each kind of bad connection: questions, connections, share of the time without events |
| `random0-3.test.ts` | random orders of everything (`FIRST`, `ROUNDS`) |
| `crowdRestart.test.ts`, `crowdHour.test.ts` (`crowd.ts`) | 1000 phones: one restart, two and three restarts, an hour without a server (`WIRING=base` with `base.config.js` for before; `FAULT=fixScatter` for a suggested repair) |
| `deadkey.test.ts` | 507 and 506: a deletion unknown and a dead key, in four states, a day of returns and late signals, five ways out |
| `silence.test.ts`, `watch.test.ts`, `way-out.test.ts`, `monkey.test.ts` | probes of the A7c/A7d review, run again |
| `joined.test.ts`, `orders.test.ts`, `guards.test.ts` | the same, but they do not wait for A7f's 2 to 7 s after a return: their red rows are red before A7g too |

`many.config.js`: several faults in one run over these probes. `appside.config.js`: the same over the app's own tests
(`FAULTS=a1,a2 TESTS=a7gFixes,walk`). Logs are in `logs/`.
