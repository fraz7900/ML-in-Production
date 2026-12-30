# T-051 H3a delta, Astra a

Reviewed 9d08c19e40483855f82749f3a980d93753381d9f through b468352773ab29cae69f28fbf9db61eea6ab7621. Base dc5dab5b1289547c130408b34ffd060fa14b3c1a. See result.json for dispositions and tests. Evidence paths are relative to data/h3a-astra2 unless otherwise indicated. No production edits.

## Reproduction notes

- Node 24.21.0, existing local dependencies. Locked typecheck and lint exited 0. Ran the original 849 shell test with the assigned lock in fresh/ before building shared. Linked local dependencies, with workspace links redirected to the copy. The shared build ran before tsc. The real try-out printed all checks ok and exited 0 (yaarian-set-try-f33dfc30).
- prepare.py copies round-one probes with isolated paths, project, ports and lock. round.py runs separately locked tests. signals.py uses a PTY. Attribution by project label. At 0.6 seconds into startup, Ctrl-C took 60.6 seconds. During Redis disruption two interrupts took 2 seconds. HUP left resources at npm exit, gone by recheck. The final-down interrupt after 150 ms left nothing and printed no success. The preflight stop printed a spurious missing Docker warning.
- real.py reads the function from README, substitutes both absolute file paths and the assigned name. Settings were private outside the copied project under the designated scratch. Added --pull never to up as required. Prebuilt image only. First-start probes timed out deliberately at 22 seconds apiece to inspect the failing health probes before Docker exhausted retries. No backend start. After the documented repair the menu, erase and probes passed. Restart tests included a simultaneous kill of all three containers and two persisted probe rows after down and up. After leaks.sh killed a database worker, a cached 200 was briefly observable during recovery as allowed by the backend README. The first password prompt attempt hit recovery. Used real.py resume on the same volume, reset disposable credentials through hidden prompts and verified the documented rotation, restart, file-only failure and restoration. Leave yaarian-set-rev2-a_postgres_data for the operator.
- The README lists cover the specified portable requirements and host choices. The direct invocation in the unchanged Compose header still takes ambient settings. Use the README function. The generic backend README migration tip about seeing a failed statement's cause in Postgres logs does not apply to this quiet set. The 60 s budget is the server's stop grace period. Host loopback binding and single instance are correctly called out.
- addresses.py renders only. Client constructors do not connect. Shell and file URL overrides were ignored. Leading zeros and default ports agree. Ranges and plus-prefixed ports yielded unusable URLs. Use decimal ports 1 to 65535 and hex secrets.
- cleanup.py uses a fresh wrapper directory only on each test process's PATH. Simulated Docker loss refused both downs and all six post-checks. When stdout was full the manual command was reconstructed from the recorded project and verified against the working-output control. Docker itself was never stopped. Killed-run recovery used the command as printed. Test credentials were cleared after inspection. No full suite, build, pull, deployment, real host power loss, physical disk exhaustion, real data, remote connection or volume removal.

## Mutation results

Each case ran separately with the stock script in a disposable copy. Output files use the case names below. Code line numbers refer to try-server-set.ts.

| Case | Observed failing check |
| --- | --- |
| healthz | 247 health checks |
| pg-norestart | 254 restart |
| trust | 327 wrong password and 335 log witness absent |
| logs-10g, limits | 299 log limits |
| sampling | 319 settings and 335 one leaked line |
| bypassrls | 307 role rights |
| owner-admin | 307 database owner |
| aof-on | 352 persistence |
| role-logs-all | 335 two leaked lines |
| no-depends | No failure, a round-one observation. Both health dependencies are present in the actual set. |
| socket | No failure, probe missing TCP host passed 247 |
| shortstop | 293 stop time |
| failready | No failure, backend probe treating HTTP 503 as healthy passed 247 |

Final verify.py checked 30 project names. No remaining containers or networks. Only yaarian-set-rev2-a_postgres_data retained. No nonempty test settings, all mutation copies restored, git status clean.
