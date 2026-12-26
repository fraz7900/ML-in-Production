not verified — the full Yaarian suite, the repository-wide gate, and CI. `shipctl report` returned `Unknown task: T-051` from the available ledger. This report is saved in the task worktree.

J3h was pushed to `agent/T-051-j3f-small-tests` at `7fae2485a0c1acac801ed3827c88445f75e53bdb`. The red reproduction commit is `f4d4bc7afe9479c0eaef232bb800f7675cb86300`. The SQL cases and the fixed-clock registration case failed before the repair and passed afterward. The clock override was removed after verification.

Typecheck and lint passed. The final focused run passed 536 tests in 21 files and reported 69 lock sites and zero violations. The dedicated `yaarian_j3h_test` database was dropped and verified absent on 127.0.0.1.

| Finding | Backend file and line | Result |
| --- | --- | --- |
| 530 / 540 / 522 / 511 | `lock-sites.ts:658`, `lock-sites.test.ts:200` | Strip SQL comments before folding whitespace. Eight cases cover both tables and line-break forms. |
| 541 | `index-shutdown.test.ts:137` | The fixed handle passes with `Date.now()` set to `1798243220313`. |
| 531 | `index-shutdown.test.ts:187` | A failing close exits 1 and emits `runtime_failed`. |
| 502 | `stop-shutdown.test.ts:130` | Wait up to 30 seconds for LISTEN setup. |
| 501 | `stop-shutdown.test.ts:139` | Assert both exact LISTEN channels in order. |
| 471 | `upgrade.test.ts:157` | The shutdown cutoff never calls `destroy` on the already-closed upgrade. |
| 500 | `stop-shutdown.test.ts:170` | The unread answer has sent headers and is unfinished before the cutoff. |
| 542 | `index-shutdown.test.ts:172` | Timing starts when close settles. A held handle exits in 1.5–4 seconds, and healthy shutdown takes under 1.5 seconds. |

Each fault ran individually with Vitest's `fsModuleCache` disabled. Every row has a load marker and a matching log.

| Fault | Outcome | Load marker |
| --- | --- | --- |
| Old scanner order | Red, eight assertions failed | `old-order.loaded` |
| Failed close exits 0 | Red, expected exit 1 | `failed-close-zero.loaded` |
| LISTEN begins 5.1 seconds later | Green as required | `listen-late.loaded` |
| Repeated first channel | Red, channel list differed | `double-channel.loaded` |
| Omit removal from upgrade tracking | Red, `destroy` was called once | `closed-socket-kept.loaded` |
| Handler never starts the response | Red, headers were unsent | `answer-never-begins.loaded` |
| 5-second fallback | Red, exit took over 4 seconds after close | `fallback-five.loaded` |
| Omit fallback | Red, exceeded 15-second signal limit | `no-fallback.loaded` |
| Healthy close takes 2.1 seconds | Green as required | `healthy-close-slow.loaded` |
