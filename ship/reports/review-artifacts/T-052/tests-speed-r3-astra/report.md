# Astra review of T-052 tests-speed

**FAIL** at `88f53c446efbec83abc02a35daa4e1631e38379e` against `92439e08e825c68b55fb8ca9a276933ed88931bf`. See result.json for the two findings. No tracked changes.

**F-T-052-1780, MAJOR.** The replacement for the 500 ms assertion misses a paging regression. A natural rewrite reuses report targets in a materialized CTE and computes the counts in the barred list before pagination. The database examines 4,000 targets for each of 800 people. The counter sees 54,120 rows because it requires a relation name. The old assertion failed twice at 756 and 992 ms. This differs from Opus 1763 because the expensive operation is the actual report count that the test explicitly limits to ten people. The text filter also skips uppercase table names and statements outside SELECT/WITH. The current inForce SELECT is captured. Counting CTE Scan nodes too catches this case and passes on the unmodified query. It does not address every possible join or SQL spelling.

**F-T-052-1781, MINOR.** Forward the discard flag in the failed-COMMIT mock. The new connection for TRUNCATE waits on the mock's connection until the pool evicts it. The measured wait fell from 10,073 to 103 ms with that change alone.

## Evidence

Workspace typecheck and lint exited 0. All 59 files passed, 874 tests, including the eight and 51 other helper users (baseline.log, 338.48 s). Node emitted listener-count warnings. No other caller passes a callback to friendCall. Its default adds a resolved await before the POST and leaves the setup and replies intact. No full suite or GitHub run.

The paired runs used the same product code and substituted base tests and helper from git in memory. See paired.sh, faults.mjs and base1.log/head1.log. Each red below had an AssertionError. The build probe simulates the emitted file list, not a compiler change.

| File | Fault | Base | Head |
|---|---|---|---|
| staff/rest | Count reports before paging over a materialized target list | Red | Green |
| staff/codes | Link to oldest closed account instead of newest | Red | Red |
| staff/command | Report busy on lost COMMIT after writing | Red | Red, trigger reached |
| staff/k3c1b | Duplicate end after 500 ms, stale ring after cancellation, cancellation instead of decline | All three red | All three red |
| admission | Give back the slot on socket close while work continues | Red, 200 instead of 503 | Same |
| consent-ordering-migration | Backfill B's confirmed revision and value from A | Red | Red |
| build | Include staff/test-decide-command.js | Red | Red |
| calls-keyed-lockcall | GET locks both consent owner rows for share | Red, coupled | Same |

In command the retry guard uses the deferred trigger or proxy COMMIT count. It checks busy/unsure, active status and no log for that account on discarded tries. It does not prove elapsed time or what caused busy. The proxy sees a literal COMMIT in a TCP chunk, not a parsed message. The viewer test retries only a completed matching response with F no longer blocked, a 503 revoke, and either a quick viewer or a slow unrelated idle request answered 200. Coupling fails immediately. I found no additional gating retry failure beyond the known gaps. Compared all three Opus result files and fault scripts. No backlog IDs repeated.

The 60 s P4 and migration limits still fail hangs. The codes hook has 25 s on TRUNCATE and 60 s overall. Build cleanup has 5 minutes on DROP and 6 minutes on the hook. An async hang fails the hook if enough job time remains. A hang starting after minute 24 can reach GitHub's 30-minute cancellation before Vitest reports it. The job cannot pass in that case. This was checked by reading the workflow and hooks.

verify.sh runs both isolated reproductions and the proposed fixes. Run from the root with these configs in data/t052-sp-a and fresh log paths. Logs base3/head3/clean/fixed cover the plan and base4/head4/repaired4 the lock. drop.log confirms neither review database remains. Scratch retained for copying.
