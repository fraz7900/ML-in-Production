## srv5 (T-051): a faster lock scan, gaps in `j5a-together.test.ts`, and a time test that a slow machine cannot turn red

Why: GitHub's long check went red on a slow machine: first two lock-scan tests passed the 15 s limit, then `clean-text.test.ts` took 12,986 ms against its 10,000 ms. No test time limit is raised here.

Four commits, 128 lines added and 75 removed.

### 1. The scan reads each text once (`src/lock-sites.ts`)

`stripComments`, `sqlStatements` (one memory for each of the four fixed `prepare` functions) and `writtenNames` are pure, so each result is remembered by its text. `writtenNames` was not in the brief: the profile put 15 % of the scan there. No rule, pattern, message or order of results changes.

- **Equal results:** a throw-away run called the old and the new scan on every input of the scan tests (25 files, 538 tests): 753 calls, 689 distinct inputs, 1895 results, no difference. The production files are among the inputs.
- **No caller changes a result:** the arrays are `readonly` and `tsc` passes; in the same run every remembered array and element was frozen, and nothing threw.
- **Memory:** it lasts as long as one test file. Largest: about 3600 texts, 10 million characters of keys. Peak of the worker on `pstatic-s5d2`: 373 MiB before, 348 MiB after; heap at its end 87 → 100 MiB (`one-live-call`: 96 → 119 MiB). No cap.
- **Production scan alone** (85 files): 859 ms → 166 ms for each later scan.

Each file in its own process on one core (load about 1.5 before, about 3 after):

| `lock-sites*.test.ts` | tests | file, before (s) | file, after (s) | longest test, before (s) | longest test, after (s) |
|---|---|---|---|---|---|
| alias-sides | 16 | 14.0 | 2.8 | 1.6 | 0.3 |
| aliases | 27 | 27.6 | 5.1 | 5.5 | 1.0 |
| c-key | 8 | 6.2 | 1.4 | 1.6 | 0.4 |
| calls-lockcall | 13 | 9.6 | 1.9 | 0.9 | 0.3 |
| calls-modes | 5 | 4.2 | 0.9 | 0.9 | 0.3 |
| calls-s5c | 34 | 25.9 | 4.7 | 1.7 | 0.4 |
| consent-s5b | 13 | 10.3 | 2.0 | 0.9 | 0.3 |
| notice | 13 | 11.8 | 2.1 | 1.8 | 0.5 |
| one-live-call | 55 | 48.0 | 8.4 | 1.3 | 0.3 |
| pstatic-s5d2 | 134 | 124.5 | 24.4 | 2.7 | 0.7 |
| rooms-s4 | 40 | 32.6 | 6.4 | 1.1 | 0.3 |
| round2-astra | 10 | 0.2 | 0.1 | 0.1 | 0.0 |
| s2a | 3 | 2.6 | 0.6 | 0.9 | 0.3 |
| safety-s5a | 11 | 11.0 | 2.5 | 1.9 | 0.5 |
| staff | 21 | 23.5 | 4.2 | 2.0 | 0.4 |
| talk | 39 | 42.4 | 8.6 | 6.1 | 1.1 |
| (lock-sites) | 70 | 1.2 | 0.4 | 1.0 | 0.3 |
| **all 17** | 512 | **395.7** | **76.7** | | |

### 2. `j5a-together.test.ts` (test file only)

One clean-up per thing, registered with `onTestFinished` as the thing is taken. The mocks go back first, the close has a 3 s limit, and a wait that does not end is named after 11 s (above Fastify's 10 s). A clean-up's close that fails or does not end fails the case, except the one rejection 601 names as part of its design (F-T-051-685: at first every rejection was swallowed). So where a close never ends, "the close did not end" is reported after the real error too.

Planted faults, before and after the repair:

| Finding | Planted | Before | After |
|---|---|---|---|
| 655 | start never settles, 601 | bare time-out, then "Maximum call stack size exceeded" | Fastify's "Plugin did not start in time" |
| 655 | start never settles, 602 | bare time-out | "the start, up to its ping, did not end" |
| 655 | start never settles, 610 | bare time-out | Fastify's "Plugin did not start in time" |
| 655 | a job's close never settles, 601 | bare time-out, then "Maximum call stack size exceeded" | "the close did not end" |
| 655 | throw after `ready()` and a hanging close | 601 time-out, all four later cases red | the planted error in 601, the three later cases green |
| 660 | `buildApp()` throws in 601, 602, 610 | the next case finds mocks, fake timers (602) or the pool | the next case finds nothing |
| 661 | `readyPool.end()` removed | 601 green | 601 red |
| 662 | start throws after the held ping | 610 green | 610 red |
| 685 | the second `app.close()` rejects | 601, 602, 610 green | 601, 602, 610 red |

The older faults still turn their case red: 591 (check moved before the ping), 602 (both guards out), 610 (`clearInterval(noticeTimer)` out), 601 (jobs closed in turn; failed close not rethrown; `Promise.all`).

### 3. `staff/clean-text.test.ts`: `framed()` takes time in step with the length (test file only)

The case allowed 10,000 ms for 100,000 characters of each of eight signs. It now asks what `WINDOW` is there for: time in step with the length, not with its square. It reads the program's own CPU time (`process.cpuUsage()`, user + system) for one long text of each sign and for ten runs of texts a tenth as long. In step with the length the ratio `10 × long / ten short` is about 10; for a square it tends to 100. The limit is **20**. The check that something is returned stays.

- **One number for all eight signs, not one per sign.** Within the time budget, one sign's parts are often under 20 ms, and unchanged code gave ratios from 2.4 to 43.7. The sum over the eight is steady.
- **Each sign has its own length:** the cheaper the sign, the longer (1,000 characters for `U+202E`, 200,000 for `U+1100`).
- **Time:** 3,283 ms before (load 6); 232 to 396 ms now (load 3.7 to 3.9), 239 ms in the run of the whole file (load 4.9). Each timed sum was 111 ms or more.
- **Green:** 20 of 20 on the final text, ratios 6.4 to 11.7: 10 runs plain (load 3.7 to 3.9) and 10 on one core shared with three busy processes (load 3.7 to 5.3). Highest ratio of unchanged code in any of my runs under Vitest: 12.9.
- **Red:** each fault planted in `clean-text.ts`, module cache off, a marker printed to show it was loaded, the file restored and compared byte for byte; 5 runs each, load 3.9 to 4.5.

| Planted | Ratio | Result |
|---|---|---|
| the letter is cut from the whole rest of the line (`line.slice(from)`) | 33 to 42 | red 5 of 5 |
| only piles of combining marks: the marks are counted again from the first for each new one (same output) | 51 to 52 | red 5 of 5 |
| only piles again, the square being V8's fast substring search | 51 to 78 | red 5 of 5 |

- **What it can miss:** a square so cheap, or in a sign with so short a text (`U+202E`, `U+D800`), that it stays under about the linear time of all eight signs. With shorter texts and a limit of 25 the second fault came out at 22 and was missed; the texts and the limit above are what changed.

### Checks

- At the final text: `clean-text.test.ts` 20 passed, `j5a-together` 5 passed, `typecheck`, `lint` and `git diff --check` clean.
- Run before the F-T-051-685 commit and part 3: all `lock-sites*.test.ts`, the eight `pr1*scan*`/`pr162*` files that use the scan, `j5a-together`, `app`, `index-shutdown` (28 files, 563 tests passed, 4 parallel processes), and `j5a-together` on one busy core (5 passed).
- The whole server suite: not run here (the orchestrator runs it).

No package added or changed.
