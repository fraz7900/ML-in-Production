# T-051 H17 delta, reviewer A

Reviewed 4b0a024d635af76e6a41503f131f6d924c97bf80 to b7643a0be538f31ad369d3d9921f4b575051907f. The base in result.json is the branch base. Test commit 782c4e01c precedes the script and README change. The delta adds three rows. The two old hand-removal rows contain only the excluded container. Filtering by ID has the same effect as clearing those specific arrays. Assertions remain intact. The new judge condition is additive.

## Reproduction commands

From projects/yaarian

    flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/server-command.test.ts
    flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h17-review2/verify.py

From the worktree root with Docker and a terminal, local t051-h9a and ports 27640–27643

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/h17-review2/both.py

The Docker program adapts round one's other.py and real.py. It uses the current instructions instead of deliberately deleting an unrelated container. The test project name, tmpfs override and explicit names for temporary probes isolate the run. It checks project inventory before and after, and uses temporary private settings. The two migration files have the same name but create different tables.

## Interruption analysis

Steps 1 and 2 read Docker state. Step 3 compares names and asks status before a shutdown. These checks do not reserve a version or compare its contents. The earlier instruction at README line 31 still requires comparing real tables if contents conflict. A build needs a fresh tag to preserve the mapping from step 1.

| Wrong image | Effect through step 4 | If interrupted before deploy |
|---|---|---|
| Mark alone | Retain backend name and remove only the mark | Existing service stays up. The exclusion already applies. |
| Live and serving | Preflight first. Stop and remove matching container, remove its mark if present, then live | Downtime begins at stop. A retained live tag still selects the bad version, so resume cleanup before starting. |
| Live and stopped | Same cleanup without stopping | Service remains down. Each remaining reference still counts if it is a tag or a previously started container. |
| Live while another serves | Remove only matching references | Other service continues, without a chosen tag until deploy. |
| In a second stopped container | Remove only that container and any matching tags | The other container stays. A never-started container alone did not count to begin with. |
| No reference | Remove nothing. Choose another version | No change. |

A retained backend name protects the image during project untagging. No step targets the database or its volume. Removing a backend container does discard its writable layer. The steps depend on correct identification, successful commands and a stable inventory. If interrupted, repeat inventory before continuing. A partial cleanup can still block a later deploy. After the final reference disappears the warning in step 6 applies immediately. Step 5 checks retained history before a start and marks previously used images before replacing containers. A refusal may leave service down. Step 6 changes nothing.

## Caller review

Both checks in change pass the same resolved target and requested tag through permit. The guard at line 209 compares complete IDs and requires a nonempty tag. For status, each pair comes from one image-list row. The automatic fallback calls verdict with one argument, so it cannot inherit the typed tag. On the migration-read failure path the other image gets its own name. No evidence that the change assigns the typed tag to another image.

## Observations

- 129/129 table rows passed in 388.45 seconds, including the three new rows. Scripts tsc, ESLint and bash -n exited 0. All five focused probes passed. The simulated lock was held for direct judge checks. For each of the seven nonempty combinations of mark, live and previously started container, deploy refused the unreadable image. With no reference it started the replacement.
- Both focused controls passed. Dropping unrelated exited containers failed the new 1421 row. Checking only the target for unreadability failed the new 1423 row. Misattributing a counting image's inspection failure to the typed tag passed the new positive row and failed the extra negative check. Only these focused rows were run against mutations.
- For 1414 the extra probe fails the serving image inspection once per command, which is cached. The replacement has all database filenames and an empty revision. The serving image is healthy and ready. Status reports a as unknown because of u. The commit refusal appears after removing u. This was simulated. Step 3 incorporates the requested text but leaves this downtime case open.
- The first Docker attempt ended in a reviewer parser error on combined repository:tag output. Cleanup completed. With corrected parsing the program exited 0. No command was refused.
- 1421 produced image_not_read twice. Only mark 3bf4cf731625 was untagged. Container 20cd59c44989 remained exited on cccb10fab512. Deploy of wrong then refused migration_changed twice on 048_review.sql. Right came up ready.
- The second case showed container 4e8e7a4b1630 exited on 29bd61de3fd0, the same ID as live and its mark. The mark on right remained. After removing the container and again after removing the wrong mark, migration_changed still refused right. After removing live, right started ready.
- In both cases repeat deploy reported running already. Status exited 1 with the retained damaged tag unreadable, wrong refused, right chosen, healthy and ready. All 47 migration names remained and review_right alone existed. The final docker ps -a, network ls and image ls inventory contained no review objects. Empty /run/lock/yaarian-set-rev15-a-command.lock remains.
- No live Docker run of the other reviewer's cases, destructive typos, concurrent manual changes or full suite. Only scratch files changed.
