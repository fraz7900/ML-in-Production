# T-051 srv4

Base `b7ad045f8461a63cf2d5a1bc76cc241a73854a31`. Red reproductions `c8be56c6`. Repairs `118a42a4`.

- **F-T-051-591.** `app.ts:404` uses `closing` immediately after the ping. The first `preClose` hook sets it at `app.ts:316`, before the later hook sets `closeRequested` at `app.ts:325`. `onClose` also sets `closing` at `app.ts:448` and clears or drains the work started before close.
- **F-T-051-590.** `staff/read.ts:78`, `:80`, `:106–107`, `:277` and `:310` read `account_erasures` through subqueries and joins. `lock-sites.ts:667` puts that file and both erase helpers in the read-only set. At `lock-sites.ts:696`, any remaining statement that mentions the table and contains `INSERT` violates the rule after the existing `EXISTS` predicate is removed. Tests cover plain, quoted and commented CTE inserts and the existing writers.
- **F-T-051-570 / 580.** The raw and stripped readings both enforce the existing rules. The message at `lock-sites.ts:679` tells authors where to put comments when only the raw reading flags a violation.
- **F-T-051-571 / 582.** Registration and WebSocket opening each have a five-second deadline with the child's current output. Proxy cleanup is attempted after a synchronous kill error. Errors retain their original order.
- **Open F-T-051-581.** The current proxy counts held chunks in either direction at `index-shutdown.test.ts:66`, and the silent case checks that count at `:234`. A verified database reply needs a query-specific pause and a corresponding server-to-client observation. That change was deferred to stay within the slice budget. The red reproduction is in `red-shutdown.log` and its assertion was removed from the final test.

All paths above are relative to `projects/yaarian/services/backend/src`.

| Finding | Red evidence | Planted fault and evidence |
| --- | --- | --- |
| 591 | `red-app.log` records three intervals after close. | Removing the post-ping guard reproduces all three calls in `fault-591.log`. |
| 590 | `red-lock.log` shows all three read-only files accepted the original plain insert. | Removing the read-only INSERT clause fails all three tests and all nine assertions in `fault-590.log`. |
| 570 / 580 | `red-lock.log` shows enforced violations without the comment diagnostic. | Clearing the diagnostic fails all three cases in `fault-570-580.log`. |
| 571 | `red-shutdown.log` shows neither stall settled by the test's outer observation deadline. | Removing the setup deadline fails both stall cases in `fault-571.log`. |
| 582 | `red-shutdown.log` shows the setup and kill errors only. | Skipping proxy cleanup after a kill error loses the proxy error in `fault-582.log`. |
| 581 (open) | `red-shutdown.log` shows the old positive chunk count with no held backend reply. | Deferred. |

`check.py` runs one Vitest worker with `fsModuleCache` disabled. Each temporary fault writes a corresponding `.loaded` marker and the runner restores the original bytes in a `finally` block. The database used was `yaarian_srv4_test` on loopback.

The three touched test files passed all 88 tests. The final scanner passed all 69 tests, and the enforced production scan reported 72 lock sites and zero violations. Workspace typecheck and lint passed. The verification run dropped `yaarian_srv4_test`. The slice is 207 changed lines, including the requested additional insert tests.
