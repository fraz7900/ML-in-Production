# Fault checks at 9378616e

Run bash data/t052-t4-a/faults.sh from the worktree root with the scratch scripts and a completed groups.log. Use fresh names when redirecting a replay. Each log contains LOADED and the Vitest count. The numbers below count executed cases only. Every counted red has an AssertionError. The changed modules were transformed in memory and each process exited. The control groups.log has 1,222 passed and one excluded across 83 files, including the real 80 and 160 column tests. probe2.log has 13 passed.

| Log | Fault | Outcome |
|---|---|---|
| reporter.log | Compare only the reported person's line | 1 red of 1 |
| mine.log | Check only the reader's erasure | 1 red of 1 |
| date.log | Require account lifetime overlap | 1 red of 2, the reversed clock |
| incoming.log | Count incoming blocks | 2 red of 2 |
| priority.log | Ask about erasure before checking direct evidence | 1 red of 1 |
| decline.log | Refuse to log a decline for cannot_tell | 2 red of 3, no and Enter |
| line.log | Say they were not friends | 1 red of 4 |
| interest.log | Render empty lists for an erased profile | 1 red of 2 |
| cast.log | Return not_stored for a found friendship | 3 red of 3, K3f, K3g, K3h |
| truth.log | Return not_stored only for the day-old friendship to reach the cast | TypeError at truth.test.ts:172 in 1 of 1, excluded from red count |
| order.log | Read flags before relationships while keeping direct evidence first in priority | 21 passed, both tmux tests omitted |
| order-probe.log | Same reversal under the new schedule | 1 red of 1 |
| next.log | Open cannot_tell directly on m only | 33 passed, both tmux tests omitted |
| next-probe.log | Same bypass in the paired menu scenario | 1 red of 1 |

copy.log is a separate wording assertion against the actual head. It produced one AssertionError in one selected test. No mutation was applied there. It is a suggestion to describe the missing record more narrowly. The requested not_stored value is present and the report retains the required evidence.

