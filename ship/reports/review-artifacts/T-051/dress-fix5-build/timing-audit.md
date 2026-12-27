# D-590 timing audit

| Changed lines | Earlier timing kept | Added or moved |
| --- | --- | --- |
| `waitForAcceptance` and `within` | `within` keeps the same five-second acceptance bound, 10 ms acceptance poll, 10 ms observation turns and final read. Its callers keep their expected connection counts. | The acceptance check moved into a helper so the stuck-response cases can use it without adding observation turns. |
| Both stuck-response rows | The single 500 ms pause, exact held count of 1, and 9,000 ms upper limit for `letGo` stay. The lower bound still requires more than 500 ms plus 2,000 ms. | Wait for acceptance before the pause. Record time in the server's connection handler and measure the full interval from acceptance to release, including the pause and any stall in it. |
| Ordinary HTTP reuse | The 300 ms first-response check and the 300 ms delay before the second request stay in the delayed row. Both rows keep the 300 ms second-response check, 300 ms post-response hold and exact held count of 1. | The immediate row sends the second request without a timer after the first response is observed. |
| WebSocket reuse | The 300 ms first-response check and the 300 ms delay before the upgrade stay in the delayed row. Both rows keep the 1,000 ms response check, 1,000 ms post-response hold and exact held count of 1. | The immediate row sends the upgrade without a timer after the first response is observed. The two rows register distinct handles in the shared fixture database. |
| Three closings behind a yes | The same `park` helper and its 10 s bound stay. | The yes must be waiting on this test's advisory key 777 before the first closing starts. |

Baseline `3087b4e93a3bc3dd8c1b4c24268e12b778279564`. Final `2ab2f00a7529457ddfd85067dcb6ba60c10b4d44`.

`before.log` and `after.log` record the timing and closing probes. `reuse-recheck.log` records the final reuse probes after the two WebSocket registration fixtures were given distinct handles. The initial shared-core runs failed on the duplicate handle. `before-clean.log` records three clean baseline runs. `core-recheck.log` and `suites-upgrade.log` record the three clean final runs. `suites-accept-closing.log` records the clean closing case.
