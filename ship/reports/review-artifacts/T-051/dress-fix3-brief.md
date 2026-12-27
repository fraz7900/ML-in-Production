# Fix pass: the steadier test must stay as strict as before (T-051, F-T-051-751, 752, 753). SMALL

Branch `agent/T-051-dress-fixes2`, from `fcb7337f98e8c268fb970a8adc190ccf16e0f945`. Only `services/backend/src/upgrade.test.ts`. Same limits as `dress-fix-brief.md` and `dress-fix2-brief.md`; scratch `data/dress-fix3/`, own database `yaarian_dressfix3_test` on 127.0.0.1, dropped at the end by its full name. No read-back needed: start at once, ask when something here is wrong.

750, 731 and 740 are repaired and stay as they are. Astra's reproductions: `dress-fix2-s/` beside this file (`run.cjs`, `compare.mjs`, `REPLAY.md`, `t051.json`). If the Opus reviewer adds findings, they come as an addition to this file.

## What is wrong

- **751 (MAJOR, regression).** "answers an ordinary refused …" and "opens a real WebSocket on a connection …" look at `held` in the moment the reply arrives. Before, they looked 300 ms and 1,000 ms after the second write, so a server that cuts the connection 180 ms later was seen. Now it is not.
- **752 (MAJOR, regression).** A refusal had to be there after 300 ms. Now it may take up to 2 s (`letGo`) plus the 1 s of `expect.poll`. The other `expect.poll` with the default limit have the same wideness (100/417, the `WeakMap` case, the 503 and 200 after a stop, 408).
- **753 (MINOR).** `expect.poll` need not look at the very end of its limit: the slow-answer case can miss a reply just inside 3,500 ms.

## How to repair it

A plain 300 ms clock would bring back the fault of 750: a computer that stands still for 400 ms makes it red. So count the limit in **short turns of the same process**, not on the clock:

- One helper, for example `within(app, ms, check)`: first wait (with a generous limit) until the server has accepted the expected connections, as `letGo` does; then look, `pause(10)`, look again, at most `ms / 10` times, and look a last time at the end. True or false, never for ever. A stand-still of the process costs one turn; a server that answers late uses up all of them.
- Use it with the OLD limits wherever a status was read after a fixed pause: 300 ms for refusals (before `letGo`, which keeps its own 2 s), for the first and second answer on a reused connection, for 100/417 and the `WeakMap` case; 1,000 ms for the 101; 3,500 ms for the slow answer. Where the old text read the status directly after `letGo` or after the stop, a short limit (300 ms) is enough. No `expect.poll` with the default limit stays for something that had a limit before.
- 751: when the reply is there, **wait the old time as well** (300 ms and 1,000 ms after the second write or later) and only then compare `held` with 1.
- Every status line, count and limit stays. No product code, no README.

## Proof (in memory, `--no-fsModuleCache`, proven loaded)

| Case | At fcb7337f | After |
|---|---|---|
| Astra's `reuse` fault (cut 180 ms into the second use), both cases | green | red |
| Astra's `late` fault (refusal 650 ms late) | green | red |
| Astra's `wrong` fault (409) | red | red |
| hold-up of 400 ms during the wait, no product fault: the 408 case, "a refused old app", the reused connection, the real WebSocket | - | green |
| the four faults of your first pass (`verify-faults.mjs`) | as you reported | the same |

Your copy of Astra's plugin goes in your own scratch. Then the whole of `src/upgrade.test.ts` three times, two of them side by side on one shared core (`taskset -c 2`), `src/lock-sites`, typecheck, lint; at most two workers.

One commit with your trailer, push the branch, no pull request. Report the full head, the table, the counts. Leave the scratch until I have copied it.
