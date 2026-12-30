# FAIL • T-051 H6 • Astra round two

Reviewed eb9217af8d3fe93c0d908a69092113de8baaff73 from 5387add71575014c28889bb3a7eafdf7c6849aec. The slice base is 4281ad5d470f80df260e03ddd100cb78e87cce91. See result.json for each disposition, observation, source line and suggested repair. 1060 was a passing control and 1064 was a second path of 1050. Neither was a separate finding in the original JSON. 1225 was excluded as requested.

## Reproduction

Run from projects/yaarian at the reviewed commit, keeping this directory at data/h6-review2b. Node 24. The copied helpers use the table's fake Docker. No new packages. Each command below stands alone.

```
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install tsx scripts/server-command.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install vitest run services/backend/src/migration-back.test.ts --maxWorkers=1
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/review.py probes
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/reader.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/deadline.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/review.py mutations
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/history.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 ../../data/h6-review2b/checks.py
flock -w 7000 /tmp/yaarian-tests-b.lock env NODE_OPTIONS=--max-old-space-size=895 npm run typecheck
flock -w 7000 /tmp/yaarian-tests-b.lock node ../../data/h6-review2b/batch.cjs
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u ../../data/h6-review2b/real.py
```

The table passed 100/100 in 325 s after local IPC was allowed. Migration tests passed 2/2. The extra probes failed 13 cases with two passing controls, then 1162 failed separately. Select a case by adding --test-name-pattern 1153 to the probes command. The reader and deadline tests each exited 1 as expected. The full deadline test keeps the 60 s value and gives each Docker call 30 s. The table's sleep stand-in skips inter-probe pauses. Three probes alone take 61.5 s.

Typecheck aborted in backend with exit 134 at 768 and 895 MiB Node heaps. Shared and mobile produced no errors. Lint and bash -n exited 0. The TypeScript API fallback loaded the whole backend program for each batch with noEmit, checked config, options, global and syntax diagnostics and checked semantics across 86+86+86+86+85 files, zero diagnostics. This is a separate check from the npm result.

## State and database

After compose stop the verified stopped backend cannot issue a new migration. In db.ts each transaction takes the same lock before changing the schema and holds it through commit. A waiting transaction whose client died before acquiring the lock cannot submit successive statements after the stop. The two psql invocations are separate transactions. The filename read itself follows the lock in its own command and sees earlier commits. No additional writer was identified between that read and up in the stated single-operator setup. No continuous exclusion of unrelated manual writers is implied.

The vulnerable step for 1153 is losing the only tag or container with the yes file across two interrupted commands. 1158 needs one cut and a change in health before recovery. 1159 requires three cuts and a transition to healthy before retry. No manual retag is needed in these three cases. 1155 is a seeded combination only. 1156 injects a failing host awk on the dissenting row and separately a failing checksum command in the unchanged inner shell fragment. The fake otherwise hashes only the fixture line and never executes the image reader.

## Test sensitivity

Each mutation ran against a selected committed test in a temporary copy. Six detected changes were the restart limit, advisory lock key, digest comparison, no-deps flag, current readiness check and global image comparison. Ignoring image identity only inside the wait passed the stale-container row. The first rm in the fake clears both containers even when only one id was provided. The separate history experiment uses one iteration of the actual interruption loop and an incorrect previous write during retry. It passed with C C A - - instead of C C B - -. The old exact assertion would reject that state. Other expected tag changes reflect the two marks, preserved previous and delayed settlement. No complete table rerun per mutant.

## Local Docker

Project yaarian-set-rev10-a2b on ports 57520–57523 used the tmpfs overlay. Initial h3a took 8.81 s, deploy h9a 9.81 s, back h3a 10.37 s. These are elapsed command times. The one-COPY h9a derivative failed a test migration. Deploy exited 1 in 17.56 s and restored h3a. Direct container inspection showed the expected running healthy image after each step. Status predicted h3a before back and h9a after recovery. Full-name cleanup and inventory found no remaining project containers, network, tags or test image. The empty /run/lock/yaarian-set-rev10-a2b-command.lock remains. No settings file retained.

No full suite, host outage, real signal interruption, real conflicting migration pair or manual database repair was attempted. Fault and cut cases used the fake. No production files edited.
