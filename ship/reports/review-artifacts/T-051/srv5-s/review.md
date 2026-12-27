# T-051 srv5 • Astra review

**PASS at 69288bf9.** No open new or regression BLOCKER or MAJOR. F-T-051-685 is a MINOR regression and F-T-051-686 and 687 are pre-existing MINOR cleanup limits. No tracked changes.

Base `a047413ee6df01e18464124d84fb4ae6797edd95` to `69288bf9b08b52171e3814ee2a37273ca238247b`. The diff touches two test-related files. The [findings](findings.json) give the reproductions and [runs](runs.md) gives every measured time with host load.

## Scanner

The cache keys cover all three functions' inputs. SQL statements have a separate text map per preparation function. The four functions have stable identities. Stripping comments scans from index zero, SQL offsets are relative to the full keyed string, and the global regex for names is created per read. SQL replacements have no external cursor. Aliases are resolved anew against the current source map. The consumers only read, filter, map, or search the cached arrays and statement objects.

I compared the two revisions using `compare.mjs`. All 1,541 full scanner calls and 2,048 SQL reads agreed, including offsets, result order and notes. Inputs covered 85 production files, 256 generated SQL texts with mixed quoting, whitespace, escape and comment forms in both orders, four preparation modes and changing external aliases. I froze returned SQL arrays and elements for reuse. The module retains unique texts for its lifetime. There is no hard size bound for a long-lived process.

I swapped the pair and talk lock calls in the in-memory production source of `talk/routes.ts`. Clean → wrong → clean → wrong → clean in one process yielded 0 → 2 → 0 → 2 → 0 violations. The actual enforced test also failed on the swap with two S0-13 messages at line 46, then accepted the restored text in the same process before asserting the saved failure. See `compare.log` and `swap.log`.

## Previous findings

- **F-T-051-655 fixed**. A stalled start produced Fastify's startup error in 601 and 610 and a named pre-ping error in 602. A stalled close reported “the close did not end”. A separate throw after ready survived the failing cleanup. The later 602, 610 and J5a tests passed. See `655-*.log` and `hang-head.log`.
- **F-T-051-660 fixed**. After a synchronous build error in each of 601, 602 and 610 the observer found the suite pool ended, no listening proxy, real timers and no spies on either job, ping or setInterval. See `660-*.log`.
- **F-T-051-661 fixed**. Removing readyPool.end left exactly one client in both 601 cases and failed both. See `661.log`.
- **F-T-051-662 fixed**. A throw after noticeTimer.unref surfaced in 610. A second variant threw after the jobs started and failed too. See `662.log` and `late-job.log`.

Older faults were detected. Moving the closing check before ping made 591 count three intervals. Removing both guards started both jobs in 602. Leaving the notice timer alive failed 610. Sequential close, Promise.all, failing to propagate the error and omitting the erase job all failed 601. Each in-memory variant was loaded in its own Vitest process and logged a marker at the fault. No tracked files were rewritten.

## Limits of cleanup

Vitest runs each finished hook in reverse registration order and records errors separately. The held ping is answered first where present. The app hook restores timers and mocks before waiting for close. The 601 proxy closes before suite shutdown. A deliberate proxy cleanup rejection failed the test and left the pool closed. A second app close rejection was swallowed in 602 and 610, unlike the base. See F-T-051-685.

The 3-second fallback limits waiting for the app. It cannot cancel a pending operation. F-T-051-686 and 687 describe an app client still answering Redis PING and a shared pool still waiting for a checked-out client. These limitations existed in the underlying shutdown paths on the base as well. Both original test failures were visible. The observer released the held resources.

## Timeouts and results

All 17 scanner files passed including one unchanged retry. During the first calls-s5c run, two cases reached 85.913 and 24.375 seconds (host load 9.80 → 75.41). The same file on the same core passed all 34 tests in 5.32 seconds (load 11.68 → 11.07), with a maximum case time of 417 ms. The failure was a timeout with no observed change to a scanner result. The initial timing script therefore exited 1. Both logs are retained.

J5a passed all five cases in each of three runs. Under three competing workers the slowest case took 4.070 seconds (load 21.05 → 17.91). No healthy J5a timeout was observed. The 11-second waits are individual limits inside the 15-second test body. Over four seconds of setup or preceding work can leave too little time for a named error on a subsequent stall. The fallback close runs in a separate finished hook with its own timeout. Its 3-second deadline cannot itself fail the case because of the catch. The new readiness request also exercises the existing 1-second readiness limit. These measurements do not guarantee a pass under severe contention.

Typecheck, lint and diff checks passed. All three load workers ended. The database had zero connections at drop and zero matching database rows after drop. See `drop.log`.

## Scope

Scripts run from the worktree root and invoke Vitest from `projects/yaarian` with one worker and the module cache disabled. `static.py` runs the comparison and static checks, `run.py` the individual faults, and `extra.py` the cleanup controls. `finish.py` repeats the first-app observation and runs `timing.py` including database removal. `retry.py` reruns scanner files with nonzero exits. The full server suite and five end-to-end scripts remain with the orchestrator. No installs, containers, pushes or commits.
