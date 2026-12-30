# T-051 H9a round 2 on 26c7aa0f5

FAIL. See result.json. All 11 original cases passed. Findings 899–901 violate fix step 2. Findings 902–905 do not gate.

## Reproduction

Local Linux, Node 24.21.0, backend tsc -p tsconfig.build.json under lock b, existing locked dependencies. The compiled build and targeted ESLint on the four changed TypeScript files exited 0. From the worktree root, baseline.sh (in this folder) ran staff and migrated the assigned database. It ran the original full-pipe.py on the build. verify.sh repeated that and the two unmodified reviewer test files after verifying the scratch sources. Both runs passed. The original Opus scripts were adapted for the worktree, two workers, the moved function and extensionless exit 1. The external hostname and alternate database probes were omitted. Compare found no mismatches in 60 random worlds. Its unscoped session count overlaps other test runs. See database.mjs for separately tagged sessions.

Keep the scratch folder at data/h9a-astra2. Use a migrated empty review database on local 5433 named yaarian_t051h9a_a2_test and export DATABASE_URL as in baseline.sh. From projects/yaarian/services/backend run separately. Each assertion below failed on this head.

    python3 ../../../../data/h9a-astra2/output.py short
    python3 ../../../../data/h9a-astra2/output.py late
    python3 ../../../../data/h9a-astra2/output.py stuck

Late drain depends on startup speed. Drain stdout after its 1 s timer expires while stderr is blocked, then drain stderr before its 500 ms deadline. The saved run used 1.36 and 1.43 s from spawn. The stuck case uses an open stdin pipe as the certificate source. No driver patch. See output.sh and logs. For 902 run node ../../../../data/h9a-astra2/database.mjs and compare round1.sh from the root. Delay 0 left no session in either version. The schedule with a delayed acknowledgement exceeded the transaction limit on both heads. No query observed lasting two seconds after exit.

## Tests and timing

No existing assertion weakened. setup.py compared the moved function including its SQL and budget constant byte for byte. mutations.py ran in scratch only, using the database environment of baseline.sh, restoring each file in finally. The first four repeat round-one mutations with the relocated function and tests. No original mutation driver was run against its hard-coded foreign worktree.

| Fault | Test result |
| --- | --- |
| Validate reader then count without reader | Process counts red |
| Skip preserved | Process counts red |
| Budget 6 s | Connected held-lock red |
| Remove both listeners | Fatal after COMMIT red, cut mid-query green |
| Close limit 20 s | Goodbye green |
| Change successful empty result to failure | Fatal after COMMIT red |
| Replace unknown_account with look_failed | Fixed word red |
| Remove stdout timer | Full pipe red |
| Remove uncaughtException guard | Malformed direct TLS red |
| Hard limit 10.5 s | Hard limit green |

The connected lock test allows roughly one second of scheduler delay. A long pause while the timer fires or rollback runs can fail it. The hard-limit test allows roughly four seconds of startup and scheduling delay. No random failure observed. A global Promise.all hook can hang a different four-input call and the proxy assumes complete markers in TCP chunks. The timing issues are possible on loaded CI, with no evidence they are frequent.

modules.py rejected each of the four imports and injected a throw and rejection while loading. All returned only look_failed and 2. A preload throwing before entry gave Node exit 1 and a stack, outside these guards. A warning left the answer intact. No app warning listener found. Server startWarnings is separate. The driver SSL advisory is suppressed in this process along with Node diagnostics. No TLS option changed.

Five seconds of delayed imports succeeded. slow.py simulated imports ready at 7 s or 7.75 s and a 400 ms pool close after a real result. The former succeeded, the latter returned look_failed at 8.05 s during close, per the whole-process deadline. The extra diagnostic in slow.log is injected by the probe. No evidence a healthy machine routinely hits that boundary. No real slow GitHub runner, successful TLS server, full suite, full typecheck or containers. Database dropped and absence verified.
