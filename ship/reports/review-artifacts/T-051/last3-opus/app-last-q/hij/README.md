# Probes of the review of A7h, A7h2, A7i, A7j (fresh Opus, round 1, head 18912aac)

Everything draws the real App with the real React over a model of the server; time is virtual. No tracked file is changed: a fault is put into the source in memory (`faults.js`, `walk-faults.js`), has its own cache folder and prints `fault X put in Y`.

Run from `projects/yaarian/apps/mobile`:

- a probe: `SLICE=r1 ../../node_modules/.bin/jest --config ../../../../data/t048-a7hij-opus-r1/jest.config.js --reporters=default --maxWorkers=2 't048-a7hij-opus-r1/report.test'`
- a probe with a fault: the same with `FAULT=fixGuard`; several faults: `many.config.js` with `FAULTS=` and `TESTS=`
- the app's own tests with a fault: `appside.config.js`; the walk: `walk.config.js`

| File | What it asks | At the head |
|---|---|---|
| `layout.test.ts` (with `layout.cpp`, `layout-bin`, `layout/`) | where "Report message" and the form's "Block" and "Back" lie (React Native's own layout engine, 108 layouts; letter widths are assumed), and what a second tap 60 ms later does | **second test red: F-T-048-576, 577**; green with `FAULT=fixGuard` |
| `report.test.ts` | 15 probes of "Report message": ids, hidden chat, words, call, "please update", suspension, deletion, after sending | green; it records facts, also those of F-T-048-578, 579 |
| `clock.test.ts` | live events after a return, with the clock changed | **4 red: F-T-048-561, 562**; green with `fixClock` |
| `returns.test.ts` | cost of returns; the 60 s between two questions; when a missed message is seen | green; it prints the numbers of F-T-048-563 |
| `moments`, `hours0-3`, `random0-3`, `orders2-0..3`, `old-answer` | suspension and lift at every moment, questions and connections in an hour, random orders | green, but the rows with clock changes and the slow 403 (F-T-048-565) |
| `crowdRestart`, `crowdHour` | 1000 phones, three restarts, an hour without a server | green |
| `timed`, `orders`, `rule`, `more` | the return and the search in random orders | green |
| `silence.test.ts` | after each of five ways out nothing goes out with the old key | green in 750 orders (`SEEDS=150 BREATH=1`) |
| `joined`, `guards` | older probes | 2 and 1 red: they do not wait for the newer waits |
| `deadkey`, `watch`, `way-out`, `monkey` | older probes | green |

About `silence.test.ts`: in its older form it closed "the last connection" every 4.5 s. A wait may now be 6 s and more, so it closed the same one twice, which sets two timers of which the stop clears one; then a connection with the old key came after the end. React Native's WebSocket reports a close once and takes its listeners away. `TWICE=1` brings the old form back: rows are red only where the probe closed one twice.

The app's rule in memory with all three repairs is `FAULT=fixAll` (guard, clock, 60 s floor). The app's own tests are green with it, but the walk: it taps "Block" within a second of the form and needs a pause there. So does probe T14.
