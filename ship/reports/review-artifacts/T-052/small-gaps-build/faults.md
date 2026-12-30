# T-052 small-gaps: faults (none committed; none left in the tree)

| Item | Fault | New test | Old tests with the fault | Logs |
|---|---|---|---|---|
| 1 | none planted: test run before the repair | red (first ends while the second waits); second order green | n/a | 1-red.log |
| 2 | config.ts: refuse FILES=on only when erasing is not "all" | red, 5 failed, 39 passed | green, 40 of 40 (main's files-switch.test.ts) | 2-fault-new.log; old run: terminal only |
| 3 | safety/routes.ts: a block also deletes the reverse block row | red, 1 failed, 15 passed (seed 1, "wrote outside blocks") | green, 16 of 16 (main's rule for blocks) | terminal only |
| 4 | safety/erase/ended.ts: two barred people end a chat for good | red, 1 failed, 11 passed | green, 16 of 16 (safety/erase/s7-*) | 4-fault-new.log, 4-fault-old.log |
