# T-051 dress repairs · Astra S · PASS

Head `faa74ed440f68e16ea6e5947b8979b98abc948d1` against `2657a48ed68b3435ad5866e65c234d55a1ecb6da`. Only friends.ts, voice-question-off.test.ts and the backend README changed. The diff passed git diff --check.

## Replay

Use the detached head, Node 24 (tested on 24.21.0), installed workspace dependencies, built shared package and the local test PostgreSQL and Redis on loopback. Keep the original logs elsewhere. Place run.cjs and review.mjs in data/dressfix-s and run from the repository root.

```sh
node data/dressfix-s/run.cjs
```

The driver creates yaarian_dressfixs_test exclusively and drops it by full name in finally. The harness uses a unique rate-limit prefix. Vitest runs with one worker and --no-fsModuleCache. Read each log since the driver permits the two expected failures.

- baseline.log has four passes. Removing the guard would allow 201 and delivery at lines 33–56. Reversing it would also reject the enabled case at 85. Moving it before visibility would change the missing and blocked cases at 65 from 404 to 400.
- late.log has S-LATE-EXECUTED and one failure at line 77, expected 400 and received 409. The Vite transform moves the guard after the friendship check in memory. The other three tests pass.
- terminal.log reproduces F-T-051-731. A separate in-memory test uses unchanged server code. Ring with calls enabled, close that app, then use a disabled app on the same database. The callee receives 409 not_accepted, the caller cancels successfully, and the same callee receives 409 conflict on the existing cancelled ID. The assertion of README line 78 fails. The test uses the harness's two-second ring window and verifies the live and cancelled states first.

## Scope

Only friends.ts:240 inserts requests. Both checks use the same process configuration, read at startup. A clean single-instance restart drains the old app. An in-flight creation on the old enabled process belongs to that configuration. No restart was simulated for friend requests. The off process refuses before writes or queued delivery, preserves the earlier visibility checks and gives no new distinction between friends and eligible nonfriends. With calls on the new predicate is false. The ordinary event and push in the test drain earlier jobs for that recipient on the same pool (delivery.ts:106–132,282–333).

README comparisons are in t051.json. Also checked the erasure edits against config.ts, app.ts, auth/delete-account.ts and safety/erase/{ended,line,loop,chat-step,main}.ts. The 48-hour floor is enforced. The 72-hour upper end is an operating target dependent on clock, uptime and throughput. An advance exception emits erase_failed and a clock refusal emits erase_waits_for_clock. The friend switch also gates the ring and join paths, and calls/must-end.ts scans every three seconds. Practice has a separate database switch.

No installs, full suites, lock scan, typecheck, lint, end-to-end runs, operator walkthrough or container changes. No tracked edits. Database drop completed. Scratch retained for copying.
