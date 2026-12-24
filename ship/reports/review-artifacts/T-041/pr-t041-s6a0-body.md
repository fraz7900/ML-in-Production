## T-041 S6a0: what "asking somebody for a practice call" stands on

The branch stands on the contract at `39b974ee`.

### For users
Nothing yet. No route, no behaviour a person or a client can see. Practice calls stay switched off.

### What changes
- **Migration 031** (`talk_requests` only): `held`; status `withdrawn_closed`; the one-open-request-per-pair index leaves held requests out; one open request per asker; indexes on the recipient's open requests and on `(requester, created_at)`.
- **`lockTalkKeys`** (`db.ts`): one exclusive key `(lock_seq, 0)` for each of two people, ascending. No other kind of key has 0 as second int. Nothing calls it yet.
- **Lock scan, rule S0-13:** the key shape only in that helper, exclusive and ascending; taken from `talk/`, for two different people, after the pair keys, once, before any row lock or write, never beside the call key. The helper is also listed with the other key helpers.
- **Words:** `HttpError.code` takes `TalkRefusalCode`; `logCode` also `talk_insert_met_row`; the log knows the five refusal words, `talk_insert_met_row`, `ring_sweep_failed` and `talk_sweep_failed`.
- **README:** one sentence with the order of locks, including the talk keys.

The ring sweep still calls `logger.error("ring_sweep")`, which writes `{"error":"internal"}`. This adds the word `ring_sweep_failed`; nothing writes it until S6b1.

### The migration
- **Locks:** `LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE` first; no other table is locked.
- **An older server beside it:** it writes `talk_requests` only in the block route (`expired` or `withdrawn_block`) and reads it for a practice call (language, join check). New columns have defaults, so those go on working.
- **Going back:** the older code runs on the newer schema; the schema need not be undone.
- **Would fail on** a database where one person already has two pending requests. No route creates a request, so only hand-written rows could do that.

### Tests
- `talk-asking-migration.test.ts`: from 030 with a request in every state; second run; each new rule; the older server's block while the migration waits.
- `talk-schema.test.ts`: `held` cannot change; `withdrawn_closed` cannot change either; columns and indexes. One refusal uses another asker, who has no open request.
- `lock-sites.talk.test.ts`: the scan's red cases and, in the database, the key shape and the ascending order.
- `talk-log-words.test.ts`: each word in a written line through the real error handler, with nothing about a person.
- `calls-end.test.ts`: one test gave a person two open requests; it now uses a fifth person. Assertions unchanged.

### Results
- Full backend suite on `0efef14e` (`--maxWorkers=3`, 15 s timeouts): 168 files passed, 1 skipped; 2142 tests passed, 10 skipped, 0 failed; 581 s.
- Touched tests, all lock scans and migration tests: 583 passed in 30 files.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- `npm run test:e2e`: 8 of 8. No script under `scripts/` names a changed word.
- 23 deliberate faults, one per rule, each turned a test red.

### Limits
- "The table lock comes first" is checked on the file's text: the first `ALTER TABLE` would take the same lock.
- The scan is textual and follows functions by name. A function that takes the talk keys must not share its name with another call (for example `create`, which `Object.create` would match).
- An id without an account gets no key, as with the pair keys.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
