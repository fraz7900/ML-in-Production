# T-052 F6b: log words, late/old-hash check, `go-on --yes`, monotonic limit, stop guard, and holding tests

## Not verified (first)
- **Full backend test suite:** not run (held for orchestrator turn per brief).
- **F6c scope (left untouched per brief):** `line.ts` / moving the line, `chat-step.ts` internals, and queue design/starvation (F-T-052-590, 591, 598, 602, 608).
- **Docker image build:** not run (only `build:server` and `dist/safety/erase/main.js` subprocess tests).
- **Real OS/host clock change:** monotonic rate-limiting (`performance.now()`) tested via `vi.spyOn(Date, "now")` stepping back 30 h in both `warnNotice` and `createEraseLoop`.
- **Migration 042 deadlock under live multi-route load:** tested via `migrate(migPool, MIGRATIONS_DIR)` with `lock_timeout=100` in connection options against `LOCK TABLE accounts IN ACCESS SHARE MODE`, confirming rollback leaves neither `erase_line` nor `042_erase_ground.sql` in `schema_migrations`, followed by clean upgrade once released.

## Complete planted faults table (one by one, `--no-fsModuleCache`, reverted after each)

| Fault | File & line | Test(s) that went red | Failure message |
|---|---|---|---|
| `appNoStart` (comment out `eraseLoop?.start()`) | `src/app.ts:429` | `app-wiring.test.ts` (behavioral) | `AssertionError: expected "vi.fn()" to be called 1 times, but got 0 times` |
| `appAlwaysChats` (`mode: "chats"`) | `src/app.ts:385` | `app-wiring.test.ts` (behavioral) | `AssertionError: expected 'chats' to be 'off'` |
| `appNoClose` (`void eraseLoop?.close()`, not awaited) | `src/app.ts:445` | `app-wiring.test.ts` (behavioral) | `AssertionError: expected true to be false` |
| `wordRemovedFromEraseLogWords` (drop `"erase_late"`) | `src/logging.ts:9` | `f6b.test.ts` (586/599) | `AssertionError: expected [ Array(1) ] to include '{"error":"erase_late"}\n'` |
| `loopNoLateWhileWaiting` (drop `hasLateChat()` while waiting) | `src/safety/erase/loop.ts:87` | `f6b.test.ts` (587/600) | `AssertionError: expected [ Array(1) ] to include '{"error":"erase_late"}\n'` |
| `hasLateChatUsesLine` (add `ended < eraseLineSql` back) | `src/safety/erase/loop.ts:59` | `f6b.test.ts` (587/600) | `AssertionError: expected [ Array(1) ] to include '{"error":"erase_late"}\n'` |
| `loopDateNow` (`Date.now` default in `createEraseLoop`) | `src/safety/erase/loop.ts:35` | `f6b.test.ts` (594) | `AssertionError: expected [ 'erase_waits_for_clock' ] to deeply equal [ 'erase_waits_for_clock', ...(1) ]` |
| `warnNoticeDateNow` (`Date.now()` in `warnNotice`) | `src/logging.ts:93` | `f6b.test.ts` (594) | `AssertionError: expected [ Array(1) ] to deeply equal [ ...(2) ]` |
| `loopNoPostSelectStopCheck` (drop stop check after `dueCandidates`) | `src/safety/erase/loop.ts:116` | `f6b.test.ts` (605) | `AssertionError: expected 2026-12-26T14:14:21.720Z to be null` |
| `loopOffErases` (drop `options.mode !== "chats"`) | `src/safety/erase/loop.ts:97` | `f6b-hold.test.ts` (589/606) | `AssertionError: expected +0 to be 2` |
| `loopNewestFirst` (`ORDER BY ended DESC`) | `src/safety/erase/loop.ts:73` | `f6b-hold.test.ts` (589/606) | `AssertionError: expected 1 to be +0` |
| `stepNoRecount` (drop `NOT EXISTS messages`) | `src/safety/erase/chat-step.ts:81` | `f6b-hold.test.ts` (570/579) | `AssertionError: expected 'erased' to be 'messages_remain'` |
| `stepDeleteAtLine` (`<=` instead of `<`) | `src/safety/erase/chat-step.ts:36` | `f6b-hold.test.ts` (556/563) | `AssertionError: step 0 microseconds: expected 'deleted_batch' to be 'not_due'` |
| `reportAfterLine` (`>` instead of `>=`) | `src/safety/routes.ts:105` | `f6b-hold.test.ts` (556/563) | `AssertionError: msg 0 microseconds: expected 404 to be 204` |
| `checkLateByLine` (count `late` with `ended_at < eraseLineSql`) | `src/safety/erase/main.ts:80` | `f6b.test.ts` (587/600) | `AssertionError: expected +0 to be 1` |
| `checkMissingLineExit0` (return `0` on missing `erase_line`) | `src/safety/erase/main.ts:91` | `f6b.test.ts` (587/600) | `AssertionError: expected +0 to be 1` |
| `checkIgnoreOldHashes` (`oldHashes = 0`) | `src/safety/erase/main.ts:87` | `f6b.test.ts` (601) | `AssertionError: expected +0 to be 1` |
| `goOnWithoutYes` (ignore `!parsed.yes`) | `src/safety/erase/main.ts:129` | `f6b.test.ts` (592) | `AssertionError: expected 'status=ok ...' to match /--yes/` |
| `cliAcceptExtraArg` (allow surplus args, rebuilt `dist/`) | `src/safety/erase/main.ts:37` | `f6b.test.ts` (603) | `AssertionError: expected '' to match /usage:/` |
| `cliPlainMainCheck` (`import.meta.url === file://...`, rebuilt `dist/`) | `src/safety/erase/main.ts:138` | `f6b.test.ts` (593/604) | `AssertionError: expected +0 to be 1` |
| `cliBadSettingStack` (print `error.stack`, rebuilt `dist/`) | `src/safety/erase/main.ts:163` | `f6b.test.ts` (593/604) | `AssertionError: expected 'Error: erasing_all_not_built\n    at ...' not to contain 'at '` |
| `loopIgnoresClock`, `loopNoFailedOrder`, `loopNoBudget`, `loopLate100`, `loopStopLate`, `stepAtLine`, `stepNoBudget`, `callAfterLine`, `forGoodNoAskedA`, `forGoodNoClosedB` | F6c / F1-F3 | **Not run in F6b** | Out of F6b scope (line/step/queue belong to F6c per brief) |
