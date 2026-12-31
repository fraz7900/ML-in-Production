# T-051 H6 fourth review A

Delta from edfa284ee81c1e3ef320e1b35a9827d2d6d27c14 to be63e2a3c927ea708807e5bdfbedfb2bd695e1f0. Main 376914760194a32fe97be0fbc382c8ca44a74008. Only 3 files, +76/-49 shell, +162/-15 table and +6/-1 README.

## Paths inspected

- Each call of called follows ask_name on that image, either directly in status, after the loop in verdict, or after a successful permit/verdict in change. The cache is per invocation and keyed by image ID. The script changes project tags only. Neither the commit nor the backend aliases change through those operations. Someone externally moving a backend alias mid-run could stale the display. No such concurrent actor in the operator procedure.
- Active, exited, paused and restarting containers with a real StartedAt count. A created-only container cannot contribute a positive witness. After stop, look and gather refresh the set. Before removing a used container or replacing live, launch marks the old image. Even a cut between two marks leaves the original references. The fast path marks old live before retagging. Recovery reads marks again. No lost image through the script in these paths.
- Each actual launch follows stop_server and a successful look without running, paused or restarting containers. Both queries in ask_database then include the advisory lock in the same psql command as the read. The first change read follows look. Status disables the DB check on a failed look. The running fast path starts no process. A timeout causes the query to fail closed. db.ts takes that key separately for each migration transaction. The second read after stopping is necessary because a running server may still be migrating.
- A failed stop with continued activity says not stopped. An unsuccessful look, or nonzero stop followed by an inactive observation, gets cautious advice to inspect status. The latter understates what was observed but does not promise continued service. Only old says nothing new started. Both failed target and failed recovery use failed. await clears deadline on success and all failures. An up failure skips await with zero deadline. The clock is whole seconds, and timeout still has the pre-existing five-second kill grace for an unresponsive process.
- No existing row or direct assertion removed. The added STARTS exclusion matches only the new between-questions case. The second cut now requires a null exit code after replaying a snapshot at shorter distances. This does not distinguish a watchdog kill from the intended signal. The hang loop now visits every index of its clean deploy. The per-call assertion checks the full short budget, not a decreasing remainder.

## Interruptions during manual recovery

1. Stop leaves the old container and live tag in place. No new image has been chosen. Resume with the stopped read. A failure of stop needs resolution before continuing.
2. A repeated rule refusal leaves the server stopped. The repeated command is real. If allowed after a correction it may itself start the target, ending the manual procedure. A changed file can require resolution before other refusals appear. Removing a started mark cannot by itself remove a live or used-container reference.
3. After manual database work the server stays stopped. The operator must track which file-specific actions completed. The script knows only migration filenames.
4. After marking, the target counts even if it has never run. This conservative history survives a cut. Live has not moved.
5. After retagging but before up, the server is still stopped and the chosen image has changed. After up the mark survives even if startup fails or status is omitted. Recheck actual health and ready state. A running manual choice can still be refused by the rule.

## Reproduction commands

From projects/yaarian, one at a time

- `flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review4/probe.py probes`
- `flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review4/probe.py mutations`

From the worktree root

- `flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/h6-review4/real.py`

## Measurements

Stock table 118/118, 291.548 seconds excluding queue time. Above the rough four-minute goal on this run. The first suite took 124.064 s, Docker failures and hangs 79.153 s, and two cuts 88.242 s. No unmodified test failed. Vitest migration-back 2/2. Bash syntax, npm run typecheck and npm run lint passed.

Independent probes exited 1 as expected on two assertions out of eight. The six prior MAJOR cases passed. Redis inspect #6 failed beside unhealthy Postgres, exit 1. Image inspections failed individually at status #9 and #15 and back #13 and #14, exit 1, no blank commit. Configured b with a chosen suppressed the prediction. The created-only witness left status and two back calls at migration_unknown with no removal. A locked retry saw both 048 and 049. A hanging post-up ps cost 4016 ms to the next stop on a 4000 ms budget. A failed look on the third stop after failed automatic recovery used failed_server_not_seen_stopped.

The alias failure says u instead of again for the correct image. The other failure is an isolated request to the judge after a real simulated cut. State before the request was "- a a,y". The stock command refused m. Feeding the proposed up directly to the fake left "m m a,m,y" with bad empty. This request tests only the judge. Also, it treats any earlier up call as recovery evidence, without verifying that the next image is was. No such wrong recovery by the actual script was observed.

Four separate mutations, each tested with a focused stock row, each exited 1

| Injected fault | Red row |
| --- | --- |
| Prepopulate the revision cache with empty text before the inspect | a name that could not be asked is never blank and never a refusal, call 9 |
| Drop only the second gather after stop | a container started by hand between the two questions counts |
| Ignore a nonzero stop after observing inactivity | a stop that was not seen says so, and after a failed stop nothing more happens, late |
| Leave an expired deadline on failed await | never ready: back by itself |

The copy was reset after each mutation. The scripts in scratch are reproducible from the commands above.

## Real Docker

Project yaarian-set-rev13-a, ports 27560–27563, tmpfs override. Deploy t051-h3a succeeded. SIGKILL after stop during deploy t051-h9a left the backend exited. Identical retry returned ready with commit 6158b85e6499 and Docker confirmed the right image and healthy. A second SIGKILL immediately after up of h6-rev13-a-late let its migrations continue. First back t051-h3a exited 1 naming only 048_review.sql. A query still showed only 048 after refusal. Waited for 049_review.sql to commit, then stopped backend. Repeating back exited 1 with both files and instructions. Verified SELECT 48 and SELECT 49. Applied started-577c3bda65bb, retagged live, ran up -d --wait --pull never. Status returned 0, t051-h3a running and chosen, healthy and ready, refused under the rule for both files as expected. Both records remained in PostgreSQL.

The trial removed its three containers, network and five tags by full name. Final docker ps -a, network ls and image ls checked in real.py, no test names. No settings retained. Empty /run/lock/yaarian-set-rev13-a-command.lock remains. No real 10 s lock timeout, real damaged image, or reviewer O cases tried. Only the two cut points noted above were signalled on Docker. No full suite.
