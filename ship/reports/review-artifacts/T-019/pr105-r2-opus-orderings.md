# PR #105 round-2 Opus delta: event orderings (b11a80b vs 3dfa9b8; code reference #104 at 0b8bb42)

Defaults: D = t_v + 5 s, Dw = t_P4 + 2.5 s, statement cap 2 s, R10 backoff 1 s growing to 30 s, alert at 5 attempts
or 60 s age (section 4.5). Pool from app.ts:45 at 0b8bb42: `new Pool({ connectionString, connectionTimeoutMillis:
2500 })`. It has no `query_timeout`, no `keepAlive`, and no `idle_in_transaction_session_timeout` is set anywhere
under src/ (`git grep -n -i -E 'query_timeout|keepAlive|idle_in_transaction' 0b8bb42 -- projects/yaarian/services/backend/src`
finds nothing). The only per-statement cap is the server-side `SET LOCAL statement_timeout`.

## O-1361: a database call that never replies (no client-side expiry)

1. t_v = 0. Verified join for a participant whose call has ended. Intake INSERT and COMMIT succeed on connection c1.
2. P1 sends the decision statements on pooled connection c2. Postgres fails over. The old primary's host stops
   answering after its kernel ACKed the query (or a NAT/LB drops the flow), with no RST. The server-side
   statement_timeout cannot deliver a reply over the dead flow.
3. t = 5 s: D. The caller fails closed (R3/R4). P3: LiveKit `participants()` returns a 5xx, so the pass is "not done".
4. t_P4 = 5.1 s: P4 step U is sent on idle pooled connection c3, which also points at the old primary. Same as step
   2: the TCP layer has nothing unacknowledged, so with no keepalive the socket never errors.
5. t = 7.6 s: Dw. The caller answers 503 (R9: "the caller stops; the chain runs on").
6. U never settles. R9 stops the chain only at a step that "fails or has an unknown outcome (error, timeout, pool
   error, lost reply)". With no client timer, nothing classifies U as a lost reply. R10 admits the target only when
   "U fails or is unknown". So there is no R10 entry, no retry, no attempt or age count, no `room_cleanup_stuck`, and
   no `livekit_removal_unpersisted`. The inbox row is pending/check (from step 1), but in the variant where step 1
   is the hung call there is no row at all. R12's list (done row, pending row, R10 entry, or the sweep with a
   fixed-code count) is not met: this schedule leaves an unresolved promise and no signal.
7. c2 and c3 never return to the pool. With the pg default `max` of 10, ten such events exhaust it. After that,
   every `pool.connect` fails after 2.5 s. Every check fails closed, every U fails at acquire, R10 fills to 256 and
   overflows. The section 4.5 sweep cannot decide anything either, because it needs a connection. Only a process
   restart recovers, and that discards R10 (O-1362).

The same applies to the R10 retry itself ("a P3 pass, then U"). An entry whose retry U hangs never schedules its
next attempt. Its attempts stay below the threshold, and its age is only checked when an attempt ends, so it never
alerts. Family C models "hang (ended by its cap)". That is the server cap, which does not end a client wait whose reply
is lost, so the harness cannot expose this. Family A0 does model I∞ for intake, so the page already accepts that
never-replying calls are real. They are only caller-bounded where a deadline covers the caller (P0 to P2), not in
the post-Dw chain or in R10.

Fix direction: put a client-side expiry on every database call (pg `query_timeout` or a per-call abort just above
the server cap, plus TCP keepalive). Treat expiry as "unknown" (R9 stops, R10 retains), destroy the client, and do
not release it to the pool. Bound each R10 attempt the same way. Add U = ∞ (never settles, even after its cap) to
families C and D, and to an R10 retry.

## O-1362: alerts owed by R10 entries are lost on restart (and are reset when an entry becomes a durable row)

Restart variant:
1. DB unreachable. LiveKit's RoomService returns 503 (for example, overloaded), while webhooks still arrive.
2. t = 0: verified join for a just-blocked user. Intake fails, so the caller fails closed. P3 is "not done", U fails,
   and the target becomes R10 entry E (R10).
3. E retries at about 1, 2, 4, 8 and 16 s (cumulative about 31 s). Each P3 is "not done" and each U fails.
4. t = 25 s: the backend is restarted. A health check that requires the DB restarts it, or an operator does. E is
   process memory and is gone. Its attempt count (4 < 5) and age (25 s < 60 s) never reached the alert.
5. If the restart period is under the threshold (a crash loop on a DB health check, or any restart every < 31 s
   during the outage), no `room_cleanup_stuck` is ever raised for any such target for the whole outage. Nothing
   counts the entries a restart discards either. R12 says the restart path ends at "the sweep backstop with a
   fixed-code count". On restart there is no count: `livekit_removal_unpersisted` is raised only on overflow.
6. Contrast with section 4.5 ("raise `room_cleanup_stuck` ... preserved across restart") and D-004 ("cleanups that
   stay pending raise the fixed-code `room_cleanup_stuck` alert"). The removal delay itself is inside D-004's
   accepted gap. The silent loss of the alert is not documented as accepted.

Long-residence variant (shows that R10 entries are not short-lived): if c1's intake INSERT reached the server and only
its COMMIT was lost on the way in, c1's backend stays idle in transaction, holding the unique-key insert. No
`idle_in_transaction_session_timeout` is set, and the server keepalive is the OS default, about 2 h. Every U
`INSERT ... ON CONFLICT` waits on that uncommitted key and fails at its 2 s cap. So E stays in memory for hours, and a
restart in that window loses it, with no alert raised if the restart came before the threshold.

Reset variant (MINOR, O-1363): E has been in R10 for 59 s with 4 attempts. The DB returns and the retry's U commits.
E exits (R10 "Exit"). U's INSERT (join-check.ts failClosed at 0b8bb42) sets neither `received_at` nor `attempts`, so
the durable row starts at age 0 and attempts 0. The postpone claim (`attempts >= 5 OR received_at <= now - 60 s`) then
needs another 5 attempts (about 1 + 2 + 3 + 4 + 5 = 15 s at least) or 60 s. The alert for a target unresolved since
t = 0 can come as late as about 120 s, not 60 s.

Overflow (for completeness, no finding): at 256 entries, new targets get `livekit_removal_unpersisted` and are not
retained. That is a fixed-code signal and the sweep re-decides them. Existing entries keep their in-memory alerts.
D-001's timer rule is respected: nothing in R10 is settled by a timer. Entries leave only on an observed done pass or
an observed U commit. But D-001's "kept until reconciled" holds for R10 only through the sweep backstop, which is
the alert gap above.
