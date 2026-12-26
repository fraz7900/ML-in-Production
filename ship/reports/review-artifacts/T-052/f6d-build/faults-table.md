| Fault | File | Loaded (mark) | Test result | Message |
|---|---|---|---|---|
| mark never moves (catch) | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 602: moves t |
| mark loses microseconds | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 602: moves t |
| same ended: >= repeats marked pair | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 602: visits  |
| same ended: omit f.id from comparison | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 602: visits  |
| COMMIT without SET LOCAL statement_timeout | src/db.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 578: sends S |
| SET LOCAL statement_timeout also without option | src/db.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 578: sends S |
| check uses old count (ended_at < line) | src/safety/erase/main.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 750: check a |
| dry-run uses old count (ended < line) | src/safety/erase/main.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 750: check a |
| CLI accepts missing ERASING in staging | src/safety/erase/main.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 751: CLI exi |
| 753: age check removed from dueForChatEraseSql | src/safety/erase/ended.ts | YES | GREEN (not caught) |  |
| 570: eraseChatStep without transactionTimeoutMs | src/safety/erase/chat-step.ts | YES | GREEN (not caught) |  |
| 538: endedForGoodAtSql drops account_b.closed_at | src/safety/erase/ended.ts | NO | RED | FAIL  src/safety/erase/f6d-guards.test.ts [ src/safety/erase/f6d-guards.test.ts ] |
