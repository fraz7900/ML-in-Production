## Clean runs

Each row is a separate Vitest process pinned to logical CPU 13. Load is the host's one-minute average at start and end. Wall time includes process startup. Case durations include hooks. The two loaded runs shared that CPU with three busy processes started and stopped by timing.py.

| Log | Tests | Wall s | Slowest case ms | Load |
|---|---|---:|---:|---|
| clean-j5a-together | 5 passed (5) | 10.84 | 2179 | 28.77 → 25.88 |
| clean-lock-sites.alias-sides | 16 passed (16) | 6.74 | 495 | 9.80 → 10.05 |
| clean-lock-sites.aliases | 27 passed (27) | 6.23 | 1003 | 10.05 → 9.50 |
| clean-lock-sites.c-key | 8 passed (8) | 4.78 | 599 | 9.50 → 9.79 |
| clean-lock-sites.calls-lockcall | 13 passed (13) | 2.92 | 360 | 9.79 → 9.79 |
| clean-lock-sites.calls-modes | 5 passed (5) | 2.42 | 547 | 9.79 → 9.80 |
| clean-lock-sites.calls-s5c | 2 failed / 32 passed (34) | 130.49 | 85913 | 9.80 → 75.41 |
| clean-lock-sites.consent-s5b | 13 passed (13) | 58.11 | 557 | 75.41 → 74.92 |
| clean-lock-sites | 70 passed (70) | 3.63 | 387 | 9.87 → 9.80 |
| clean-lock-sites.notice | 13 passed (13) | 4.06 | 883 | 74.92 → 69.80 |
| clean-lock-sites.one-live-call | 55 passed (55) | 10.61 | 406 | 69.80 → 60.76 |
| clean-lock-sites.pstatic-s5d2 | 134 passed (134) | 28.86 | 659 | 60.76 → 40.25 |
| clean-lock-sites.rooms-s4 | 40 passed (40) | 8.12 | 393 | 40.25 → 37.83 |
| clean-lock-sites.round2-astra | 10 passed (10) | 0.75 | 47 | 37.83 → 37.83 |
| clean-lock-sites.s2a | 3 passed (3) | 1.36 | 343 | 37.83 → 35.44 |
| clean-lock-sites.safety-s5a | 11 passed (11) | 3.36 | 601 | 35.44 → 35.44 |
| clean-lock-sites.staff | 21 passed (21) | 5.97 | 425 | 35.44 → 34.20 |
| clean-lock-sites.talk | 39 passed (39) | 13.11 | 1511 | 34.20 → 28.77 |
| retry-lock-sites.calls-s5c | 34 passed (34) | 5.32 | 417 | 11.68 → 11.07 |
| loaded-1 | 5 passed (5) | 18.83 | 3652 | 25.88 → 21.05 |
| loaded-2 | 5 passed (5) | 20.17 | 4070 | 21.05 → 17.91 |

## Differential and static checks

| Log | Exit | Wall s | Load |
|---|---:|---:|---|
| compare | 0 | 6.21 | 3.81 → 4.14 |
| typecheck | 0 | 24.01 | 4.14 → 7.27 |
| lint | 0 | 9.86 | 7.27 → 7.07 |
| diff | 0 | 0.01 | 7.07 → 7.07 |

## Faults and controls

Each process loads one in-memory variant. Markers count executions at the changed statement. Skips come from the case filter. Red cases are expected for planted failures. The repeat-head and second-close runs are the unexpected passes in F-T-051-685. The hang-head observer deliberately asserts that Redis has disconnected after recording its status and closing remaining resources.

| Log | Markers | Tests | Wall s | Load |
|---|---:|---|---:|---|
| 591 | 1 | 1 failed / 12 skipped (13) | 2.27 | 5.42 → 5.42 |
| 601-all | 2 | 2 failed / 3 skipped (5) | 4.80 | 5.22 → 4.97 |
| 601-seq | 2 | 2 failed / 3 skipped (5) | 3.91 | 4.97 → 4.97 |
| 601 | 2 | 2 failed / 3 skipped (5) | 3.00 | 5.42 → 5.22 |
| 602 | 1 | 1 failed / 4 skipped (5) | 2.78 | 4.97 → 4.97 |
| 610 | 1 | 1 failed / 4 skipped (5) | 2.13 | 4.97 → 4.97 |
| 655-close | 1 | 1 failed / 1 passed / 4 skipped (6) | 16.42 | 4.72 → 4.85 |
| 655-combined | 1 | 1 failed / 1 passed / 4 skipped (6) | 5.26 | 4.50 → 4.72 |
| 655-start-601 | 1 | 1 failed / 1 passed / 4 skipped (6) | 15.21 | 4.85 → 5.14 |
| 655-start-602 | 1 | 1 failed / 1 passed / 4 skipped (6) | 16.48 | 5.14 → 5.10 |
| 655-start-610 | 1 | 1 failed / 1 passed / 4 skipped (6) | 15.73 | 5.10 → 5.13 |
| 660-601 | 1 | 1 failed / 1 passed / 4 skipped (6) | 1.75 | 4.67 → 4.67 |
| 660-602 | 1 | 1 failed / 1 passed / 4 skipped (6) | 1.99 | 4.67 → 4.46 |
| 660-610 | 1 | 1 failed / 1 passed / 4 skipped (6) | 2.04 | 4.46 → 4.46 |
| 661 | 2 | 2 failed / 3 skipped (5) | 5.06 | 4.97 → 4.73 |
| 662 | 1 | 1 failed / 4 skipped (5) | 2.33 | 4.73 → 4.73 |
| hang-head | 1 | 2 failed / 3 passed / 1 skipped (6) | 26.37 | 8.44 → 9.87 |
| late-job | 1 | 1 failed / 1 passed / 4 skipped (6) | 2.52 | 4.50 → 4.50 |
| leased-head | 1 | 1 failed / 1 passed / 4 skipped (6) | 31.77 | 5.75 → 6.07 |
| normal-head | 1 | 5 passed / 1 skipped (6) | 12.74 | 7.60 → 8.44 |
| proxy-error | 1 | 1 failed / 1 passed / 4 skipped (6) | 2.16 | 4.46 → 4.46 |
| repeat-base | 2 | 2 failed / 3 skipped (5) | 3.41 | 4.65 → 5.00 |
| repeat-head | 2 | 2 passed / 3 skipped (5) | 3.29 | 5.00 → 5.96 |
| second-close | 2 | 3 passed / 3 skipped (6) | 3.26 | 4.46 → 4.50 |
| swap | 1 | 1 failed / 69 skipped (70) | 1.75 | 5.42 → 5.42 |
| wrong-job | 2 | 2 failed / 3 skipped (5) | 3.00 | 4.73 → 4.67 |
