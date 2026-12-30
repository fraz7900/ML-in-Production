# T-051 H6 round 1, Astra a

Head 5387add71575014c28889bb3a7eafdf7c6849aec against 4281ad5d470f80df260e03ddd100cb78e87cce91. Use the worktree root with this folder at data/h6-review. Scripts use the committed workspace tools. Each numbered fake case is in cases.txt. probes.py takes the PR fake and appends the cases, with hooks for a migration committing on image read, a failing current probe and the caller environment. probe-results.txt is the observed output before the assertion traces.

```
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 180 python3 data/h6-review/probes.py
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 450 python3 -u data/h6-review/real.py
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 180 python3 data/h6-review/table.py 0
flock -w 7000 /tmp/yaarian-tests-b.lock timeout 500 python3 data/h6-review/table.py 1 2 3 4 5 6 7 8
```

Probes exited 1. Fourteen red cases, including 1064 as a second path for 1050. Control 1060 passed. A retry after a cut during automatic restoration of B retried the failed deploy and restored B with pending cleared.

## Real Docker observations

The first run used unreadable owner-only fixture files. I discarded that run for migration evidence, corrected their modes and repeated. The harness exits 0 on completed observation, including when the server script makes an unsafe choice. It uses the try overlay, ports 57300–57303, project yaarian-set-rev6-a, an image check container name prefixed by the project, the local h9a base, no pull, no network for the build and one COPY per test image. It checks private values in script output and verifies the file digest after each invocation. Docker cleanup checks found no matching containers, networks or images after both runs.

- First deploy on empty Postgres with only Redis beside it succeeded. Plain up retained fa0942fda75f, ready and through 047.
- 1050. Deploy slow (55e637402efa), SIGINT to its command group at the waiting line, exit 1. Plain up ran slow. Last migration was 047, status reported cut off and ready no. Deploy t051-h9a while slow was starting. The PATH wrapper only adds a seven-second delay to Docker run, after the DB query. The migration sleeps six seconds, then commits. Observed “the image has every migration of the database”, “ready: t051-h9a”, exit 0, max filename 048_review.sql. Plain up retained fa0942fda75f running. Expected refusal or waiting until the applying server settles and rechecking. No actual data damage simulated.
- Fresh set with hand-tagged h3a (577c3bda65bb) then deploy h9a succeeded. Plain up retained h9a and previous was h3a.
- 1055. Deploy no (f8552a1d1869) commits 048 and fails 049. Auto refused, exit 1, container exited. Status said “back would start: t051-h9a”. Back itself refused 048 with “-- back: no: incompatible”, exit 1. Plain up restarted the failed no image as advertised.
- 1051. Deploy yes (f1437fd2f68a), same 048 name but a different body and verdict, again fails 049. Observed “going back” and “not deployed. Back in service: t051-h9a”, exit 1. Last migration 048, review_marker existed (only no creates it), healthy yes, ready yes. Plain up retained fa0942fda75f running. Expected refusal.
- 1065. At the 1055 refusal, the named line is only a reason. No backend README steps cover this fixture. Following the manual instructions literally would tag h9a live without resolving 048. I did not perform that manual override.

## Independent checks

Typecheck and lint from projects/yaarian each exited 0. Backend vitest run src/migration-back.test.ts exited 0, 2 passed. Baseline table 70/70. The table copy changes only script and scratch locations. Each mutant ran alone and was restored in finally. Afterward the original and scratch script SHA-256 both began e3f8549522955c4c.

| Mutation | Detected by, examples |
| --- | --- |
| 1 Ignore final stopped-state check | a server that does not go |
| 2 Allow no | never ready, way back shut and back past no |
| 3 Keep pending after success | a new version, the first one |
| 4 Skip stopping | fail and hang at the stop, second command |
| 5 Remove restart threshold | None, 70/70 passed |
| 6 Accept image match without health | never ready, way back open and shut |
| 7 Skip previous on back | back, second back |
| 8 Bypass migration coverage | an image without a database migration |

No real daemon interruption, terminal disconnection, physical host failure, manual migration repair, production data, full suite or live two-server overlap test. Signal 9, hangs, simultaneous commands and Docker faults used the fake. Ctrl-C used the real set. No observed secret in script output. I did not inspect other users' process views or exhaust every path, alias or signal combination.
