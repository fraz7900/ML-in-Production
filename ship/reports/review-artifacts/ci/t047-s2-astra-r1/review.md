T-047 S2 review at 097613cf. Each test run uses one worker and a name filter.

## F-T-047-141

The saved backend copy has the original server and a single extra wait in join-removal.test.ts between starting the release timers and calling postSigned. To reproduce from head, insert this line immediately after the try at line 483 in the copy.

    await new Promise(resolve => setTimeout(resolve, 450));

Run in /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s2-astra-r1/projects/yaarian/services/backend

    TMPDIR=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s2-astra-r1 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/node_modules/.bin/vitest run src/join-removal.test.ts --maxWorkers=1 --no-cache -t "timeout with an uncertain listing"

Observed with unchanged server at scratch line 485, expected 503 and received 204. The second lock releases about 450 ms after the request starts, within the 650 ms decision budget.

## Other observations

Head passed two join-check and three join-removal cases. Removing detach gave waiting and one blocker in both files (lines 83 and 117). The join-check run also omitted the generation check in decideUnderLock and got denied at line 252. A 100 ms record statement cap resulted in zero attempts in (a) and pending in (b). Omitting queueRoomCleanup at join-check.ts:141 gave zero cleanup and due counts at line 225 in both. The separate room_started branch does not affect those cases.
