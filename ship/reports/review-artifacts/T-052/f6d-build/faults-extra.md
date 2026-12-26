| mark also moves when budget expires mid-pair | src/safety/erase/loop.ts | YES | GREEN (not caught) |  |
| 538: endedForGoodAtSql drops f.removed_at | src/safety/erase/ended.ts | YES | GREEN (not caught) |  |
| 538: endedForGoodAtSql drops account_a.closed_at | src/safety/erase/ended.ts | YES | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 538: endedForGoodAtSql covers all five perm |
| 538: endedForGoodAtSql drops account_a asked_at | src/safety/erase/ended.ts | YES | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 538: endedForGoodAtSql covers all five perm |
| 538: endedForGoodAtSql drops account_b asked_at | src/safety/erase/ended.ts | YES | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 538: endedForGoodAtSql covers all five perm |
| 570: <= changed to < in dueForChatEraseSql | src/safety/erase/ended.ts | YES | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 570: eraseChatStep passes transactionTimeou |
| 753: age test missing ONLY in the list | src/safety/erase/loop.ts | YES | GREEN (not caught) |  |
| 753: age test missing ONLY in the first count | src/safety/erase/chat-step.ts | YES | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 753: list skips a too-young pair standing b |
| 564: report INSERT drops evidence_text | src/safety/routes.ts | NO | RED | FAIL  src/safety/erase/f6d-guards.test.ts > F6d guards: 753, 538, 564, 570 > 564: a POST /v1/reports held before INSERT  |
| ROLLBACK after SET before COMMIT fails -> release healthy | src/db.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 578: release |
