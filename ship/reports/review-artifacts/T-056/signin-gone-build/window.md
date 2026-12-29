# The 3 000-a-second window against the real repair (75a45038d), 2026-12-29 04:33, one run of 55 s
Same computer and sign-in pool as `signin-measure` (3, one held by LISTEN). 5 s windows, run in this order; all reached 2 998 to 2 999 a second.
"Without" = the repair's condition turned off in memory (what main 0fbbc538 does). Ordinary person asks every 100 ms.

| run | phones | repair | tries | refused | longest wait ms | session SELECTs | lookups/s | loop delay p99 / max ms | load at start |
|---|---|---|---|---|---|---|---|---|---|
| 0 | none | with | 49 | 0 | 14 | 0 | 0 | 6.5 / 8 | 10.0 |
| 1 | leave | without | 49 | **19** | 2506 | 9 235 | 1230 | 8.9 / 26 | 10.4 |
| 2 | leave | with | 49 | **0** | 15 | 4 186 | 837 | 6.5 / 16 | 11.7 |
| 3 | leave | without | 49 | **7** | 2519 | 11 143 | 1485 | 7.3 / 23 | 11.0 |
| 4 | leave | with | 49 | **0** | 26 | 4 061 | 812 | 8.4 / 36 | 10.3 |
| 5 | leave | without | 49 | **7** | 2509 | 10 398 | 1386 | 9.8 / 26 | 10.0 |
| 6 | leave | with | 49 | **0** | 15 | 4 259 | 852 | 6.4 / 19 | 10.6 |
| 7 | stay (control) | with | 49 | **17** | 2537 | 8 128 | 1083 | 14.5 / 32 | 11.6 |

- **The repair helps:** refusals 7 to 19 without, 0 with; longest wait 2.5 s against 15 to 26 ms; queue about 7 550 against 30 to 43.
- **Spread:** the runs without differ a lot in refusals (7 to 19), the runs with do not. Loop delay shows no difference beyond its spread.
- **Phones that stay are no better** (17 refusals), as expected. Without-repair runs of staying phones were not made now.
- With the repair 10 735 to 10 932 lookups were skipped; about 3 700 SELECTs per run still went to phones that left after `BEGIN` or unheard until then.
- Lookups/s = SELECTs over the time until the pool was quiet (7.5 s overloaded, 5 s not). It falls with the repair because less is asked, not because less can be done.
- Raw: `window-numbers.json`, `window.test.ts`, `window.config.mjs`, `phones.mjs`. No code changed.
