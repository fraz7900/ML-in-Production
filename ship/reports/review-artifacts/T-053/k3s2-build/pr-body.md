## K3s2 staff menu repair

Branch `agent/T-053-k3s-menu-words` at `fd3493495c6481e33e7a0bd126aed035b207a4c0`, based on `9d9016706dd0b33fe2c4f5d2b329000d98ed780f`. Two files changed, 186 insertions and 9 deletions. The only product file has 19 insertions and 9 deletions.

- `menu.ts` keeps the restart advice beside a receipt until reader recovery and deduplicates failed-read notices. Report navigation uses the report reread when the pair lookup fails or finds no other report, and cycling preserves the current report in the seen set.
- If `m` stays on the same report, the decision remains through Enter whether the sibling closed or was refused. Plain `b` clears the report notice as before. `reports()` matches the pinned head.
- `k3s-menu.test.ts` adds the ten failing reproductions and four green Opus controls. The separate 859 expectation correction verifies that the decision is shown once on each report page and absent from the list and menu after `b`.

## Red, green and fault checks

The tests-first head had 10 red and 21 green. All four Opus controls caught their original faults at that head. Both corrected 859 tests remained red using the exact pinned menu module, with counts `0, 0, 0, 0` instead of `1, 1, 0, 0`. The corrected focused run passed all 52 cases across the new menu file and the older K3m and K3n files.

| Finding | Planted fault | Reproduced failure |
|---|---|---|
| 850, 856 | `dropsAdviceBesideReceipt` | Advice disappears on Enter beside the code receipt |
| 850 | `neverDropsAdvice` | Advice stays after recovery |
| 851 | `firstReadDecides` | The refreshed report gives contradictory navigation and skips the newly arrived sibling |
| 852 | `failedReadUsesOldPair` | The closed sibling is opened and logged |
| 857 | `forgetsCurrent` | Cycling after refusals opens the current report |
| 858 | `duplicatesFailure` | The read-failure notice occurs twice on the list |
| 859 | `clearsDecisionOnStay` | The receipt disappears from the report after `m` and Enter |
| 855 | `newestByTime` | Reversed closing times prevent correct handle selection |
| 855 | `emptyPairOpens` | An empty pair reopens a closed report. The final replay uses the equivalent stale-pair fallback after reread |
| 855 | `dropsAllKept` | The reader recovery discards the decision answer with the advice |
| 855 | `keepsFirstOnly` | A different read-failure notice disappears from the menu |

Every fault ran separately with `--no-fsModuleCache` and an evaluated-module marker. Original Opus results are under `original-opus/`; final runs are in `faults-final.log` and the individual fault logs.

## Verification

- All 31 K3s menu tests passed. Both older files in the focused run also passed, including their refused-sibling cases.
- The full staff and lock-site run passed 590 of 591 tests. K3k 714 hit its known registration-fixture failure with HTTP 400 at the step that expects 201. The K3k file rerun passed all 49 tests, including 714. The lock-site scan found 72 sites and zero violations.
- Typecheck and lint passed. The dedicated PostgreSQL database was dropped and verified absent.
- Full-server tests, end-to-end checks and the repository-wide gate were outside this repair run.
