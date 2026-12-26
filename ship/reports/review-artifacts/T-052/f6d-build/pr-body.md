# F6d: narrow repair after F6b and F6c (T-052 E6)

Branch: `agent/T-052-f6d-last-points` from `82e95d4d609236f394db67c0ac746d193a38fb16`.

## Changes
- **602 = 590 (`src/safety/erase/loop.ts`)**: replaced bounded `failedOrder` / `MAX_FAILED_TRACKED` / `UNNEST($1::text[])` with a single `(ended, id)` mark (with `ended` selected as `${ended}::text` to keep all microseconds). Orders `CASE WHEN (${ended}, f.id) > ($1::timestamptz, $2::text) THEN 0 ELSE 1 END ASC, ${ended} ASC, f.id ASC LIMIT $3`. Advances the mark on `erased`, `not_due`, or when a step throws (including after budget expiry); does not advance when budget runs out mid-pair.
- **578 (`src/db.ts`)**: inside `commit()`, when `transactionTimeoutMs` is set, checks remaining time and sends `SET LOCAL statement_timeout = ${rem}` before `COMMIT`. If no time remains or the `SET` fails/arrives late, rolls back cleanly (bounded `ROLLBACK`), releases the client **exactly once**, and rethrows the original error. Adds one comment line noting the unfixed slow-`SET`-answer case (`timing.mts`). Zero extra statements when `transactionTimeoutMs` is absent.
- **750 (`src/safety/erase/main.ts`)**: `check` (`due`, and the due side of `oldest_hours`) and `dry-run` now filter with `dueForChatEraseSql("f")`. `late` stays as before.
- **751 (`src/safety/erase/main.ts`)**: CLI throws `erasing_setting_required` and exits 1 before opening the DB when `config.erasingSettingMissing`.
- **752 (`services/backend/README.md`)**: added `redis_unreachable` to the list of start failures.
- **Tests**:
  - Red commit `d4f298c0`: `src/safety/erase/f6d.test.ts` (602, 578, 750, 751).
  - Updated only the second half of `src/safety/erase/f6c-d.test.ts` (replaced bounded memory assertion with 6+ failing pairs, `candidateLimit: 2`, healthy pair erased in one trip around).
  - Guard tests in `src/safety/erase/f6d-guards.test.ts` for 753, 538, 564, 570.

## Untouched product files
`line.ts`, `ended.ts`, `chat-step.ts`, and `safety/routes.ts` are unchanged.

## Planted Faults (`--no-fsModuleCache`, proven loaded via mark file)

| Fault | File | Loaded (mark) | Test result | Message |
|---|---|---|---|---|
| mark never moves (catch) | `src/safety/erase/loop.ts` | YES | RED | `f6d.test.ts`: `moves the mark when a step throws` |
| mark loses microseconds | `src/safety/erase/loop.ts` | YES | RED | `f6d.test.ts`: `moves the mark when a step throws` |
| same ended: `>=` repeats marked pair | `src/safety/erase/loop.ts` | YES | RED | `f6d.test.ts`: `visits all due pairs with same ended` |
| same ended: omit `f.id` from comparison | `src/safety/erase/loop.ts` | YES | RED | `f6d.test.ts`: `visits all due pairs with same ended` |
| COMMIT without `SET LOCAL statement_timeout` | `src/db.ts` | YES | RED | `f6d.test.ts`: `sends SET LOCAL statement_timeout before COMMIT` |
| `SET LOCAL statement_timeout` also without option | `src/db.ts` | YES | RED | `f6d.test.ts`: `sends SET LOCAL statement_timeout before COMMIT` |
| `check` uses old count (`ended_at < line`) | `src/safety/erase/main.ts` | YES | RED | `f6d.test.ts`: `750: check and dry-run` |
| `dry-run` uses old count (`ended < line`) | `src/safety/erase/main.ts` | YES | RED | `f6d.test.ts`: `750: check and dry-run` |
| CLI accepts missing `ERASING` in staging | `src/safety/erase/main.ts` | YES | RED | `f6d.test.ts`: `751: CLI exits 1` |
| 753: age check removed from `dueForChatEraseSql` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `753:` |
| 570: `eraseChatStep` without `transactionTimeoutMs` | `src/safety/erase/chat-step.ts` | YES | RED | `f6d-guards.test.ts`: `570:` |
| 538: `endedForGoodAtSql` drops `account_b.closed_at` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `538:` |
| mark also moves when budget expires mid-pair | `src/safety/erase/loop.ts` | YES | RED | `f6d.test.ts`: `moves the mark when a step throws` |
| 538: `endedForGoodAtSql` drops `f.removed_at` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `538:` |
| 538: `endedForGoodAtSql` drops `account_a.closed_at` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `538:` |
| 538: `endedForGoodAtSql` drops `account_a` `asked_at` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `538:` |
| 538: `endedForGoodAtSql` drops `account_b` `asked_at` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `538:` |
| 570: `<=` changed to `<` in `dueForChatEraseSql` | `src/safety/erase/ended.ts` | YES | RED | `f6d-guards.test.ts`: `570:` |
| 753: age test missing ONLY in the list | `src/safety/erase/loop.ts` | YES | RED | `f6d-guards.test.ts`: `753:` |
| 753: age test missing ONLY in the first count | `src/safety/erase/chat-step.ts` | YES | RED | `f6d-guards.test.ts`: `753:` |
| 564: report `INSERT` drops `evidence_text` | `src/safety/routes.ts` | YES | RED | `f6d-guards.test.ts`: `564:` |
| `ROLLBACK` after `SET` before `COMMIT` fails -> release healthy | `src/db.ts` | YES | RED | `f6d.test.ts`: `releases client exactly once` |
