## T-053 K3s staff menu

Branch `agent/T-053-k3s-menu-words`, head `9d9016706dd0b33fe2c4f5d2b329000d98ed780f`.

The tests-first commit is `01c5ee1c4cea73990b556a55b31052ceea589be2`. All eight cases failed at the pinned base and passed with the fix. The base assertions are in `red.log`, and the focused green run is in `green.log`.

- `menu.ts` keeps the current report open without an extra audit entry, refuses an outdated closed handle before confirmation, prints a single read failure, refreshes the account-gone notice, drops the narrow-window warning on Enter, and keeps the last decision across a mistyped handle.
- `read.ts` adds one boolean for a newer closed account. The menu gives no newer handle. The post-confirmation refusal stays in place, and the newest closed account still issues a linked code.
- `decisions.ts` describes `banned` at the time of the decision. `k3s-menu.test.ts` covers the seven findings and the test-only cases.
- Older tests changed in `k3k-repro.test.ts` (one approved expectation in the 696 closed-successor case), `decisions.test.ts` (the 821 wording in the result matrix), and `k3m-sorting.test.ts` (the 821 wording in one case name and its two assertions).

The 783 follow-up keeps the restart notice until a successful read confirms recovery. Its regression initially saw notice counts `1, 0`, expected `1, 1` (`busy-red.log`). It passed after the one-line repair.

## Fault checks

All 16 faults ran separately with `--no-fsModuleCache`, an evaluated-module marker, and a failing assertion. The individual logs are `fault-<name>.log`.

| Finding | Fault | Observed failure |
|---|---|---|
| 762 | `762` removes the guard for a pair with no other open report | No notice and two `open_report` lines for the current report |
| 763 | `763` restores the confirmation for the obsolete handle | Missing guidance and `Type code` shown |
| 767 | `767` restores the raw notice list | Read-failure sentence occurs twice |
| 783 | `783` restores the unchecked notice on Enter | Restart advice remains after recovery |
| 783 | `forgetWhenBusy` restores the earlier refresh condition | Notice counts are `1, 0`, expected `1, 1` |
| 784 | `784` and `narrowDuringConfirmation` keep the width warning | The warning survives the next Enter in both paths |
| 820 | `820` restores clearing the kept decision on a missing handle | The lookup warning carries onto confirmation, or the kept decision disappears after a clear |
| 821 | `821` restores the present-tense ban response | Current active status appears beside the wrong refusal wording |
| 822 | `neverForgotten` retains the receipt after showing an account | The receipt appears on the menu after cancellation |
| 822 | `newForgets` discards the receipt after Type new | The receipt is absent from the menu after cancellation |
| 823 | `swallowAccount` drops the failed account-read warning | The report screen has zero warnings |
| T-055-445 | `swallowBio` drops the failed bio-read warning | The report screen has zero warnings |
| 845 | `repeatMinute` repeats the retry sentence on Type code | Menu, confirmation and cancellation counts are `1, 2, 0`, expected `1, 1, 0` |
| 768(a) | `closeNotInDecisions` excludes staff closings from report history | The earlier `close_account` entry is absent |
| 768(b) | `refusedCodeIsUnsure` sets `wrote` before the first insert in memory | A definite refusal is reported as uncertain |

## Verification

- The full staff and lock-site run passed 1,018 tests in 61 files on `2bf7164dc5f35067246ffee8cbfcbbc7a01d23ff`.
- Final head passed all 17 K3s menu tests, workspace typecheck and lint. The dedicated test database was dropped and verified absent.
- The full staff and lock-site run at the final head, full-server tests, end-to-end scripts, and the repository-wide gate were left to orchestration.
