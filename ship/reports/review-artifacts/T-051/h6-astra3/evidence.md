# T-051 H6 review A

Reviewed edfa284ee81c1e3ef320e1b35a9827d2d6d27c14 against 376914760194a32fe97be0fbc382c8ca44a74008. Run each script from the worktree root. Each test script takes the B slot itself.

## Baseline

`bash data/h6-review3/checks.sh` passed. The table ran 97 cases in 214.55 s. Migration tests passed 2/2. Typecheck and lint both exited 0, including with the two existing untracked mobile files.

## Reproductions

`bash data/h6-review3/rule.sh` appends probes.ts and rule.ts to the table fixtures, running the head script against the stock fake except where explicitly injected. All ten additional assertions failed as expected at this head. A failure by step name repeats on all subsequent matching calls. Probes 1300 and 1301 therefore use single call indices.

| Finding | Observation |
| --- | --- |
| 1300 | #6, Redis inspect alone fails after unhealthy Postgres. Output includes redis not known and process exits 0. |
| 1301 | #9 fails, running commit blank but chosen shows 020202020202. #19 fails, refusal says n (commit ) and exits 0. |
| 1302 | Running b, configured b, chosen a. Status predicts up starts a while reporting settings_image_not_live. |
| 1303 | Synthetic success with no output for redis inspect yields not healthy and exit 0. |
| 1304 | After cut 30 the scheduled second call 19 is never reached. The retry finishes at call 17, exit 0. |
| 1305 | Only the created container has 048 with yes. Status offers back a. The stock fake records forbidden sha256:a at up, but the command says ready and exits 0. Status now refuses a with migration_unknown. Cutting at rm instead yields the same refusal on retry. |
| 1306 | The README uses the refusal before the manual stop. Between that refusal and the stop, the simulated database advances from 048 to 049. The first refusal names only 048, the second adds 049 and its distinct required action. This tests the documentation's assumption, not a requirement for the initial refusal to predict a future commit. |
| 1307 | A script mutation bypassing the deploy-only check starts an image missing 048 and the independent judge records no fault. The normal dedicated deploy row still checks this case. |

For 1308, `bash data/h6-review3/deadline.sh` failed. The first post-up ps hung for the remainder of the shortened 4000 ms limit. The next stop started 5039 ms after ps started. The test measures that interval only.

## Mutations

`bash data/h6-review3/probes.sh` runs each mutation separately with the matching stock rows selected by name. Each selection exited 1.

| Mutation | A failing stock row |
| --- | --- |
| Ignore every no | back past no line |
| Skip changed checksum | a changed migration that is not applied |
| Permit mixed history | no mixed line |
| Drop the lock on the post-stop query | a migration that commits while the server stops |
| Drop old live mark on fast path | what serves, but :live says another |
| Allow three restarts | three restarts of the new one |

## Real Docker

Run `bash data/h6-review3/real.sh` to repeat the two SIGKILL cases and 1305. The test intentionally fails at the final check on this head. After the post-stop SIGKILL the backend had exited. Retrying deploy t051-h9a returned 0 and healthy. After SIGKILL in await, status saw t051-h3a starting, ready yes. Retrying back t051-h3a returned 0, already running and confirmed healthy. Both status calls returned 1 for the unrelated unreadable image.

1305 was confirmed on Docker. A manual up applied 048_review.sql (yes, SELECT 1). A forced replacement with --no-start left a Created container on that image. The next manual tag selected t051-h3a before up. This sets up the same Docker state as interruption after create and again after tag. Status then said t051-h3a could start via back. Back returned 0, ready. The following status showed t051-h3a running, healthy and ready but refused the same image with migration_unknown for 048_review.sql. No intervening operator change. The test assertion failed as intended.

Both cleanup runs checked docker ps -a, docker network ls and docker image ls with no test objects left. No settings file remains. Lock /run/lock/yaarian-set-rev12-a-command.lock may remain.

Compose v5.8.0, tmpfs override, project yaarian-set-rev12-a, ports 57560–57563. The first trial started t051-h3a. Concurrent back exited 1 with another_is_running. Deploy t051-h9a and back t051-h3a both exited 0. The bad image exited immediately on start, deploy exited 1 with Back in service and t051-h3a was healthy. At the first post-stop cut, status correctly reported no running backend. An unrelated unreadable image made status return 1 and the first harness stopped there. Cleanup found no remaining test names. The rerun accepts 1 with not known.
