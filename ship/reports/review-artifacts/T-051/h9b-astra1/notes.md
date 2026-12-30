# T-051 H9b • Astra round 1

Reviewed 17d6e5075c3097993eec3d9af7f8538182dbed6a through 926e6d63b6ca3e37fb7c06a047b3858ed731f89e, 348 insertions in the three named files. No changes to the tracked tree. Reproduce from the repo root at that head. Keep these files together under data/h9b-review. The scripts use loopback only. The check suite finishes with deliberately failing regression tests.

```
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 100 python3 -u data/h9b-review/probe.py
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 320 python3 -u data/h9b-review/real.py
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 410 python3 -u data/h9b-review/checks.py
```

From projects/yaarian, both exited 0.

```
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 180 npm run typecheck
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 180 npm run lint
```

## In-memory Compose set

Additional interruption run from repository root, exit 0

```
flock -w 7000 /tmp/yaarian-tests-a.lock timeout 310 python3 -u data/h9b-review/inner.py
```

The watcher paused only waiting.js in this project's backend. After SIGKILL to the host shell, a second invocation immediately failed at lock. The stopped Node process disappeared at 12,079 ms from watcher start. The surviving server branch sent only erasing after the parent died. A fresh run after that succeeded with all three calls. Compose down completed.

real.py exited 0. Docker Compose used project yaarian-set-rev5-a, both compose files, --pull never, local yaarian-backend:t051-h9a, ports 57702–57705 and a local HTTP receiver on 57700. Each row below comes from a fresh invocation of the pinned job. No stderr. The last row includes the preceding restart. The harness shut the project down and emptied its temporary file.

| State | Exit | Calls | Failed checks |
|---|---|---|---|
| Healthy | 0 | all | none |
| Compose restart of backend, healthy again, count 0 | 0 | all | none |
| SIGTERM to PID 1 from inside backend, Docker restarted it, healthy again, count 1 | 1 | urgent and erasing | restarts |
| Postgres stopped | 1 | none | ready, postgres, restarts, log, urgent, erasing |

There is no general ten-minute blackout after a manual restart. During downtime readiness or exec can fail. After recovery the count and log window can still suppress the first call. The short README does not explain that distinction. Backend logging.ts serializes compact fixed error fields, including the literal internal fallback. Startup can write bare startup_failed. Ordinary commit, warning, ready_again, route (including /internal/livekit) and clean shutdown lines do not match those patterns. Lost database connections can legitimately produce internal. The automatic restart was detected even without a matched log word.

## Stand-ins

probe.py exited 0 as a recorder. Use regression.py for assertions. For a healthy run each /well, /urgent, /erasing and /readyz arrived once by GET, empty body, Host for the local port and Accept */*. No user agent or marked .curlrc header. No redirect followed. A proxy received all four absolute URLs and Proxy-Connection in the proxy case. Fixed output only throughout. The local URL userinfo case added Authorization.

Missing docker, daemon failure and missing timeout suppressed all private calls. Missing curl sent nothing. Missing flock stopped at lock. Missing date, free, df or awk, renamed Redis, absent health, a backwards jump on a positive restart count, or a failed date conversion suppressed only well. The empty-docker label itself exercises the baseline because the stub keys Docker by subcommand. Empty inspect, info, urgent, erase and logs were run separately. Empty successful logs passed. An error followed by 80,000 ordinary records failed. A spaced Docker root was passed whole. Full disk with a conventional device failed. A spaced source field defeated that check. Broken port, threshold and urgent URL together left only erasing.

staff/urgent.ts computes the reader count separately and can still give exit 0 and result=ok. The script correctly withheld urgent for about_reader=1. safety/erase/report.ts returns failure for a missing line, overdue chats or accounts and old hashes in every mode, with additional kinds under all. Stand-ins for off, chats and all each allowed the good last line with exit 0. A late result, a good result with exit 1 or trailing noise suppressed only erasing. No real overdue records were created.

## Mutations and timing

The original npx --no-install tsx scripts/look.test.ts passed all seven tests. mutations.py copied the test and script into scratch, applied one change at a time, and restored the script in finally each time. The first six ran the indicated test by name under Node 24. The survivor ran the full file. cmp verified restoration.

| Planted fault | Result |
|---|---|
| Allow 80% disk | exit 1, disk at 80 % |
| Reject exactly three internal lines | exit 1, all well |
| Require about_reader=1 | exit 1, all well |
| Reduce restart interval to 30 seconds | exit 1, restarted lately |
| Add a User-Agent | exit 1, all well header assertion |
| Ignore minimum memory | exit 1, 255 MB available |
| Read ten seconds of logs | exit 0, all seven passed |

The overlap test at lines 203–212 depends on the second process getting scheduled during a three-second sleep and finishing within two seconds. The 590 s restart fixture ages while other tests run. These are timing risks inferred from the source, not observed failures.

duration.py exited 0 as a recorder. With every helper stalled the first invocation of flock still blocked at 46.05 s. Stalls of docker, df and free together ended at 28.01 s with exit 1, no private calls and no remaining session processes. Individual two-second samples for date, awk, curl, timeout and flock were terminated by the harness. regression.py independently verified that date alone exceeded 46 s. Both SIGTERM and SIGKILL to the main process left the delayed urgent check running, the lock held and two further calls delivered before the descendants exited. On the same read-only inode a second job exited 1. Across atomic replacement two copies of all three calls arrived. No separate filesystem was mounted or tested.

regression.py exited 1 as intended. All nine tests failed with 13 assertion failures. See result.json for the exact mapping. F-T-051-1019 uses the atomic replacement sequence in duration.py. For F-T-051-1013 avoid the first ten minutes after local midnight because date treats an empty string as midnight. For F-T-051-1014 the default real curl had a clean argv and environment, a forked Bash still exposed the URL through /proc, and pre-exporting the three lowercase variables also exposed it in curl. Only booleans were recorded from /proc.

