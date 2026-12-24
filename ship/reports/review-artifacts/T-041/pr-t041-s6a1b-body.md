## T-041 S6a1b: asking somebody for a practice call

Stacked on S6a1a (`3a834cb9`), with the joined server trunk `4326f222` merged (no conflict; typecheck and the scans are green on the result).

### For users
Nothing yet. The route is there, but the switch in the database is off, so every ask is answered with `practice_off`. No screen calls it.

### What changes
- **`POST /v1/talk-requests`** (`talk/routes.ts`), design section 8, steps 1 to 6: sign-in, 400 for oneself, the limit for each minute, one snapshot for the refusals that need no lock, then pair key shared, talk keys, the rows the insert could meet, one statement with all facts, run-out rows to `expired`, the insert, commit, events.
- **Replies:** 201; 200 for a repeated key; each refusal with its word and status; `cache-control: private, no-store`. A held request answers like a shown one, and the person asked gets no event.
- **No row from the insert** is a fault of the server: 503, log word `talk_insert_met_row`.
- **Settings:** `TALK_REQUEST_TTL_SECONDS` 60 (at most 300), stamped on the request; 10 asks per person and minute.
- **Lock scan (S0-13), five earlier gaps:** it now reports a key of another kind taken after the talk keys, talk keys for other people than the pair keys, row locks or writes through an SQL constant of the file or with a comment inside the statement, the key shape with `lock_seq` in either mode, and a helper that takes only part of the keys. It no longer reports a trailing comma or `people[0]`. A comment names what it still does not see.
- **Tests that were missing** for the facts (S6a1a), and one comment in `logging.ts`.

### Not in this slice
The 3 places for creates and the common limit of 2 seconds (S6a1c, next). Until then an ask waits as long as the database allows.

### Tests
- `talk/routes.test.ts` (16): held against shown byte for byte, headers too; each refusal word; own state first, and no waiting for a refused person; asking oneself; ten a minute; run-out rows of both people, also behind a sweep that rolls back, with a fact changed during the wait; the key (repeat, other choice, twice at once); two at once at the daily limit and at five open ones; circles of three; 20 rounds of two asking each other; the empty insert. Orders are forced with locks and read from `pg_locks`; a test-only trigger stops one role between its facts and its insert.
- `talk/facts.test.ts` and `lock-sites.talk.test.ts`: the new cases.

### Results
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass. `npm run test:e2e`: pass.
- Deliberate faults, each now turning a test red: 25 for the facts, 25 for the scan, 25 for the route.
- Full backend suite on `d93201ce`: 171 files passed, 1 skipped; 2246 tests passed, 10 skipped, 0 failed (607 s).

### Limits
- Events are tested at the call to the delivery, not over a socket. A call made by asking and accepting is proven with S6d1.
- An old and a new account of one line asking at the same time is not run through the two routes; the count over the line is tested in the facts.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
