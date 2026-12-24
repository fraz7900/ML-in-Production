## T-041 S6a1c: asking never holds up the server

Stacked on S6a1b (`d93201ce`).

### For users
Nothing yet: practice calls stay switched off. Once they are on, an ask that would have to wait long gets an error after 2 seconds and can be sent again, and waiting asks do not slow down the rest of the app.

### What changes
- **3 places on each server** for storing a request (`talk/routes.ts`). Who gets none waits without a database connection. A refused ask and a repeated key take no place.
- **2 seconds for everything**, from the wait for a place to the COMMIT; beyond it 503 `internal` and nothing stored (unless the time ends in the COMMIT itself; then the same key finds the request).
- **Three texts:** the README says that a closing, too, can wait behind a request that waits for a call's row (F-T-041-1841); a comment in `app.ts` says what a join check does that gets no connection (1842); the comment on the room sweep names the pool it really uses (1843).

### Also in this slice: what was open from S6a1b
- **Tests** for what no test saw in the create: events only after the commit, a repeat of an accepted and of a cancelled request, the lifetime setting, a repeat that waits for nobody, a held old request of the other person left alone, nothing committed when the insert gives no row (F-T-041-1921).
- **Lock scan:** a key written out as SQL behind the talk keys is reported (1922); an SQL constant that stands between two functions is no write of the one above it (1923).
- **Migration 031:** a test reads from `pg_locks` that it locks no table but `talk_requests` against writers (1883).

### Tests
Added to `talk/routes.test.ts`, waits and their ages read from `pg_locks`:
- what changes while a create waits counts: for the account key, a talk key, and the old row held by a sweep and by a cancel;
- 503 after 2 s with nothing written, somebody else who asked later gets through, and the same key then makes the request;
- the 2 s are for all waits together;
- with the old row held, only three creates of a server keep a connection; a profile read, a repeat and a refusal are answered at once;
- a server that shuts down while creates wait ends, and each gets 503.

### Results
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`, `npm run test:e2e`: pass.
- Full backend suite on `2b8dc956`: 171 files passed, 1 skipped; 2261 tests passed, 10 skipped, 0 failed (620 s).
- Deliberate faults for the earlier points: the nine in the create, two in the scan and one in the migration each turn a test red.
- Deliberate faults for the two limits: 7 of 8 each turned a test red. The eighth, a wait for a place without a limit of its own, cannot be seen from outside: every holder of a place ends within its own 2 s, and who gets a place too late has no time left for the transaction.

### Limits
- A client that goes away while waiting for a place stops waiting; no test holds this.
- A time that ends inside the COMMIT is not forced in a test.
- Several tests stop a create and release it again within its 2 s; on a very slow machine they could fail by time.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
