# T-041 S3: `calls/` learns the kind of a call, and one live call per person

Checked against `8d424063` (S2, #197). `main` has no newer change in `calls/`, `rooms/`, `safety/`, `consent/` or `lock-sites.ts`, but only
`main` has the S1 contract (`packages/shared/src/talk.ts`), so S3 starts from `main` after #197 is merged. Paths are under
`projects/yaarian/services/backend/`; `routes.ts` alone means `src/calls/routes.ts`. "Live" means `ringing` or `accepted`.
**Nothing here was run.** What rests on PostgreSQL behaviour only is marked (P) and is the first red test.

## Recommendation

1. No `live_slots` table. **One exclusion constraint on `calls`** (migration 027) holds "one live call per person". It follows from `state`,
   so nothing is taken or given back, and `safety/routes.ts` needs no line in S3.
2. Two PRs: **S3a** the limit and its reply, **S3b** the kind. Each is safe alone.
3. A caller whose friend is busy gets the existing `receiving_off`, never `conflict` (section 4, for the orchestrator or the human).
4. Before friend or practice calls are switched on, the server must end a call whose room is empty (section 4, last point).

## 1. Places that assume a friendship or a ring time

| Place | Today, with a practice row (`friendship_id`, `ring_expires_at` NULL) | Smallest change | Slice |
|---|---|---|---|
| `routes.ts:23-36` `CallRow` | the type is wrong | union on `kind`: friend row (both set) or practice row (both `null`, `planned_end_at` set, state only `accepted` or `ended`) | S3b |
| `routes.ts:38-43` `callView`, `:46-49` `callReply` | `toISOString` of null: 500 on GET and on every action | practice: build `TalkCallView`. It needs `language`, which is only in `talk_requests`: one plain read by id. The guard of 026 makes it immutable, so no lock | S3b |
| `accept-session.ts:50-55` `withMarker` | `CallView.parse` refuses it: 500 | parse with the schema of the kind; the same marker rule (D-112) | S3b |
| `routes.ts:73` `lockCall` | no row; the `!` hides `undefined` | read the friendship for `friend` only. Keep the declared type, so `rooms/` compiles untouched; S4 makes it optional | S3b |
| `routes.ts:82-84` `readCall` | `LEAST` ignores NULL: "ended" after `CALL_MAX_DURATION_MINUTES`, not at the planned end | `CASE` on kind: practice uses `planned_end_at` | S3b |
| `routes.ts:124-127` `callDeadline` | TypeError: every end, block and token of that call is a 500 | practice: `planned_end_at`; any other kind or a missing time: `0` (due now) | S3b |
| `routes.ts:236-241` `reconcileAcceptedCalls` | picks the row, then `prepareRoom` throws. **One such row stops the rest of the maintenance pass, every second** (`src/app.ts:215-223`): request expiry, warm-up, report deletion | the same `CASE`; `callDeadline` no longer throws | S3b |
| `routes.ts:131` `finishCall` | `calls_talk_end_check` refuses it: 500, the call never ends | for a kind that is not `friend`, also set `ended_at = clock_timestamp()` and `end_kind` | S3b |
| `routes.ts:319-323` `readProbeTarget`, `:424-427` previous call | takes a practice call of the same two people for the previous call and **ends it** when its room is empty | add `kind = 'friend'` to both | S3a |
| `routes.ts:500-532` accept, decline, cancel | accept of an `accepted` call repeats; the rest is 409 | not `friend`: only `end`, else 409 `conflict` | S3b |
| `routes.ts:245-298` `deliverRing`, `:119-122` `expired`, `:148-161` ring sweep | not reachable: `calls_talk_stage_check` forbids `ringing` | one guard at the top of `deliverRing` (not `friend`: return) | S3b |
| `rooms/mint-precheck.ts:35-43`, `rooms/routes.ts:46,55-60`, `rooms/join-check.ts:112,119-123` | TypeError: no token; the join check fails closed | `callEligibility(kind, "token" or "join")` | **S4** |
| `safety/routes.ts:55-64` block | finds the call by its two people and ends it through `expireCall`/`finishCall` | S3: none. S5: pass `blocked` as the cause, withdraw requests | **S5** |
| `terminal.ts:16-34`, `routes.ts:165-233`, `rooms/media.ts`, `rooms/sweep.ts:35`, `safety/routes.ts:98`, `consent/off.ts:33` | right already: by call id, by pair, or friend calls only | none | - |

`rooms/mint-precheck.ts:29` reads the ring time only when `ringing`: the union should narrow there without an edit; typecheck decides.
`finishCall` gets an optional last argument for the cause: `hangup`, `time_up` (from `expireCall`), else `lost`. A block then stores `lost` until
S5 passes `blocked`. It must have a default: a block may never fail because a cause is missing. Friend rows keep NULL, as today.
Old state in every UPDATE: `:131` add `AND state = $n` (the state just locked), `:142` add `AND state = 'ringing'`, `:518-521` replace
`state <> 'ringing' OR ...` by `state = 'ringing' AND ...`. `:151` has it. No row updated in `:131` or `:142` is an error, never a silent pass.
`open` has no view and is refused by S1. S3 treats it like an unknown kind: due now, no reply shape (404).

## 2. One live call per person

| | `live_slots` (design 2.3) | partial unique index | exclusion constraint |
|---|---|---|---|
| Right by itself? | only if every path takes and gives back | **no**: A as caller of one call and callee of another are two columns, and no unique index sees both | yes |
| Paths to change | create, 3 in `calls/`, later S5, S6. Forget one, and the person can never call again | - | none |
| Rollback, then forward | the old server ends calls and leaves the slots: people stay locked out | - | the old server obeys it too |
| New locks | `accounts` in the migration (foreign key), a new lock level | - | none on `accounts` |
| Cost | simple SQL, more code | - | an unusual expression; a check reads about two thirds of the live rows (fine for thousands) |

**Recommended: the exclusion constraint.** The table is simpler SQL, but its correctness lives in code that later slices also write.

```sql
-- 027_one_live_call.sql
LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE c record; kept text[] := '{}';
BEGIN
  FOR c IN SELECT id, caller, callee, state FROM calls WHERE state IN ('ringing','accepted')
           ORDER BY (state = 'accepted') DESC, COALESCE(accepted_at, created_at) DESC, id LOOP
    IF c.caller = ANY(kept) OR c.callee = ANY(kept) THEN
      UPDATE calls SET state = CASE c.state WHEN 'accepted' THEN 'ended' ELSE 'expired' END,
        ended_at = CASE c.state WHEN 'accepted' THEN clock_timestamp() END, end_kind = CASE c.state WHEN 'accepted' THEN 'legacy' END
        WHERE id = c.id AND state = c.state;
      INSERT INTO room_cleanup (call_id) VALUES (c.id)
        ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp(), stale_sid = NULL;
    ELSE kept := kept || ARRAY[c.caller, c.callee];
    END IF;
  END LOOP;
END $$;
ALTER TABLE calls ADD CONSTRAINT calls_one_live_per_person EXCLUDE USING gist (int8multirange(
    int8range(hashtextextended(caller, 0), hashtextextended(caller, 0), '[]'),
    int8range(hashtextextended(callee, 0), hashtextextended(callee, 0), '[]')) WITH &&)
  WHERE (state IN ('ringing','accepted'));
```

- (P) GiST supports `&&` on multiranges since PostgreSQL 14; Compose has 16.16. No extension. A call is the set of its two people, and two
  live calls may not overlap. Two ids with the same 64-bit hash would only make a false "busy"; the chance is negligible.
- No new column: `talk-schema.test.ts` compares `SELECT * FROM calls` and must stay unchanged.
- **Who survives:** an accepted call before a ringing one, then the newest, because the older one is more likely abandoned. The loser ends as
  `ended`/`legacy` or `expired`, and the running server's `retryRoomCleanup` closes its room and settles its provisioning record. No event is
  sent; apps read the state again when they reconnect after the deploy. If a pair were still missed, the ALTER fails and nothing is applied.
- **If (P) fails** in the first red test: stop and tell the orchestrator. The fallback is the design's table, plus a repair for stale slots.

**Every path that ends a call** (all change only `state`, so all free both people at COMMIT): `finishCall` `routes.ts:131` (hang-up `:514`,
deadline through `expireCall` `:139`, replacement `:443`, block `safety/routes.ts:61-63`); `expireCall` `:142`; ring sweep `:151`; decline and
cancel `:518`. `expireCall` is also reached from the token route, both join decisions and provisioning. There is no other writer of `state`.

**Creating a call:** the INSERT at `routes.ts:451` already says `ON CONFLICT DO NOTHING`, which also covers an exclusion constraint (P): no row
comes back. Only the reply after it changes (section 4). S6 must use the same form.

## 3. Locks

The lock design is not on `main`: it is `projects/yaarian/docs/lock-coupling-design.md` at `3fdab413`, branch `docs/T-029-lock-coupling-design`.

**One new wait, no new level.** The INSERT (level 9, after the previous call's row) can now wait for the transaction that is creating or
ending a live call of the same person with somebody else. One rule keeps this free of deadlocks: **after a transaction has written
`calls.state` or inserted a call, it never waits for another transaction.** It holds today:

| The creator's INSERT meets | Result |
|---|---|
| creation by another pair sharing a person | one waits, holding no index entry of its own (P: speculative insert), then conflicts, or wins if the other rolled back |
| end, decline, cancel, expiry (action or sweep), block of the other call | normally refused before the INSERT by the busy fact (section 4); in a race it waits for a transaction that has only its own `room_cleanup` row left |
| `cleanRoom`, `prepareRoom` (both can hold a row across an RPC) | their call is already live and committed: the busy fact refuses first, without waiting |
| consent OFF, terminal path, report, chat; block of the same pair | they write no `state`; the block is serialized before, on the pair key |
| its own previous call, just ended | no wait: while that call was live, nobody else could hold a live call with either person |

- A three-person ring (A-B, B-C, C-A) has no cycle: a waiter holds only shared account keys, its own pair and call keys, and at most its own
  friendship row, and the transaction it waits for needs none of these any more.
- S6: the INSERT must be the last statement that can wait. S5: end calls one transaction per call, not many in one.
- **Dropped from the design:** moving `queueRoomCleanup` before the UPDATE, and `ORDER BY id` in the ring sweep. Both served the order of
  `live_slots`. The clean-up row is only touched under its own call's row lock, so the order cannot matter. The S3 line in `tasks/T-041.md` names it.

**Lock scan.** It does not see the new wait: it knows `FOR ...`, advisory locks and writes to accounts, not an INSERT. Add one rule, S0-12, for
`calls/`, `rooms/`, `safety/` and `consent/` (not all of `src`: `join-fixtures.ts` is scanned as production and inserts calls):
(a) `INSERT INTO calls` only in `POST /V1/CALLS`, always with `ON CONFLICT DO NOTHING`; (b) `UPDATE calls SET state` only in `calls/`, and its
WHERE names a state. With a mutant for each. Existing scan tests replace exact text: do not reformat the key and row statements of `lockCall`
(`:68-70`), the start of `readCall`, or the first statements of `POST /v1/calls`.

## 4. What changes for friend calls

New for them too: whoever is in a live call, ringing included, can neither start one nor be rung by anybody else. Today both calls exist, and
the caller learns nothing: 201, it rings, it expires.
**What replies tell today:** `receiving_off`, `quiet_hours` and `no_mutual_consent` already differ on the wire. The app shows one text for all
three ("This friend can't take calls right now", `apps/mobile/src/viewmodel/callUi.ts:48-50`). 409 `conflict` today is only about the pair's own call.

| Option, when the FRIEND is busy | What the caller learns | |
|---|---|---|
| **1. `receiving_off`** | "cannot take calls now". On the wire it equals the friend's own switch, so "in a call" is a guess. Right text, no app or contract change | **recommended** |
| 2. `conflict` (what happens with no work) | almost certainly "in a call with somebody else", and by asking again, when it ends. Wrong text in the app ("Calls are unavailable right now") | no |
| 3. 201, and never ring | nothing for 60 s | no: it needs a call outside the limit, and a false "ringing" |

None says with whom. In 1 and 2, someone who asks two friends again and again could see both become free at the same moment and guess; the limit
of 6 calls a minute slows this and does not prevent it. Only option 3 closes it.

Rules for option 1, all in `decideRing` (`routes.ts:364-396`), which runs before the locks and again after the last wait:
- Two facts in its one statement: `mineBusy` and `theirsBusy`, a live call of that person other than the pair's own friend call.
- Order: today's refusals first, then `mineBusy` 409 `conflict` (own state), then `theirsBusy` 409 `receiving_off`. If both are busy, the
  caller hears only about itself.
- When the INSERT returns no row, read again whether the caller has a live call: yes `conflict`, no `receiving_off`. Without this the race
  gives the busy friend away. Two friends who ring each other at once still get 201 and `conflict` (`backend.test.ts:758`).
- S6, practice: own state first, everything about the other person `not_available`.

Consequences to accept or decide:
- An overdue call counts as live until the sweep, normally about a second. The next ring then works.
- A busy friend gets no `call.missed`: no call was made. Today the second caller's ring expires and leaves one.
- A friend who rings again and again keeps a person busy for others. Declining frees them until the next ring; withdrawing consent or blocking stops it.
- **An abandoned call now blocks both people for everybody**, for up to `CALL_MAX_DURATION_MINUTES` (default 120). Today it affects only the pair, and
  their next call replaces it. LiveKit closes an empty room after 60 s (`rooms/media.ts:116`), but nothing ends the call. No user can start a call
  yet, so S3 may merge. Before either kind is switched on, S4 should end a call whose room stays empty (cause `lost`). Not in S3: it needs LiveKit
  events, and a third person's ring must not end a friend's call.

## 5. Old server, new tables, rollback

- **An old server on 027:** friend calls work, and the limit holds for it too. Its reply for a busy person is `conflict` (option 2). Its loader ignores
  files it does not know. No stale data either way, so 027 needs no down migration.
- **An old server and a practice row** (after S6): 500 on read, end and block, and a stopped maintenance pass (section 1). So before a rollback past
  S3b: switch the kind off, end all practice calls, wait until `room_cleanup` is empty.
- **Deploy:** stop, then start (M1 runs one instance). 027 waits for running transactions on `calls`, then holds the table until it commits.

## 6. Tests, red first

S3a, new `src/one-live-call.test.ts` (`PairLockScenario`: `hold`, `park`, `waitBlocked`; no sleeps):
1. The constraint, in SQL: one person in two live calls in every role mix, `ringing` and `accepted`, friend and practice, refused by name; ended
   calls never count; `ON CONFLICT DO NOTHING` returns no row. **This proves (P): write it first.**
2. Upgrade, with the pattern of `before026()` in `talk-schema.test.ts`: a chain A-B, B-C, C-D and a triangle; who survives; the losers' states,
   causes and clean-up rows; one with an accept digest; other calls unchanged; a second run changes nothing.
3. Races: an open transaction inserts a live call B-C, and `POST /v1/calls` A to B is parked behind it. Commit: 409. `ROLLBACK`: 201. Every role mix.
   Then A-B, B-C and C-A parked together on `tableLock("calls")` and released: one 201, two 409, no `40P01`.
4. Each way to end a call (hang-up, decline, cancel, ring expiry by sweep and by action, deadline, replacement, block) frees both people for a third.
5. Replies: a busy friend and `receiveCalls: false` give the same status, body and headers, also in the race; own call `conflict`. A practice
   call of the same two friends is not probed, ended or replaced.
6. `src/lock-sites.one-live-call.test.ts`: S0-12, with its mutants.

S3b, new `src/calls-kind.test.ts`, on practice rows seeded with an accepted request:
1. GET and `end` reply with `TalkCallView`; the marker for the caller, the accepting and another session; a stranger gets 404.
2. Accept, decline, cancel are refused. `end`, the planned end and a block end the call with time and cause; a repeated end returns the same call.
3. One maintenance pass with an overdue practice call ends it and still runs the later steps. `callDeadline`: friend unchanged; practice; 0 for an unknown kind or a missing time. No ring, `call.missed` or VoIP push for a practice call.

Unchanged and green: the list in design section 6, plus `talk-schema`, `pr159-*`, `calls-warmup-consumer`, `sweep*`, `cleanup-*`, `lock-sites.*`,
`consent-s5b-*`, `pr162-*`. I searched the tests that insert calls or use three people and found no person with two live calls; CI decides.

## 7. Split

| PR | Content | Lines, about |
|---|---|---|
| **S3a** | 027, busy facts and reply, `kind = 'friend'` in the two look-ups, S0-12, tests | 45 + 30 + 25 + 270 = 370 |
| **S3b** | row union, replies, deadline, end cause, old state in every UPDATE, action guard, maintenance, tests | 120 + 230 = 350 |

S3a first. Alone, it changes friend calls only by the limit. S3b alone changes nothing for users: no practice row can exist before S6. Both are in
`calls/`, so both are CRITICAL.

**If the review of #197 changes 026:** S3a uses `calls.kind`, `ended_at` and `end_kind` with the word `legacy`; S3b uses `kind`, `planned_end_at`,
`calls_talk_end_check` and the immutable `talk_requests.language`. A stricter id check changes nothing here.

## Where the design differs from the code, PROJECT.md or this note

1. `live_slots`, its helpers and level L10: replaced (section 2). With it go clean-up before the UPDATE and `ORDER BY id` in the sweep (section 3).
2. The design's migration keeps the OLDEST accepted call. This note keeps the newest: the older one is more likely abandoned.
3. The design's `TalkCall` does not exist. S1 has only `TalkCallView`, for `practice`, with a `language` that `calls` does not store.
4. The design treats `open` like `practice`; S1 refuses it. It sends friend calls through `callEligibility`, which calls the same friend rules: S3
   keeps today's calls, less change.
5. The design's losing friend caller gets `409 conflict`, which tells the caller that the friend is in a call (section 4).
6. The design does not mention the stopped maintenance pass, the abandoned call, or old servers leaving slots behind.
