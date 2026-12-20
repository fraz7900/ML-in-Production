# T-028 slice 2 · When has a viewer seen consent?

**Recommendation for human decision.** Keep the privacy goal of D-093(b) and order **confirmed** snapshots.
Require an authenticated receipt before advancing the watermark. This changes the approved protocol, cost
and D-092 app behaviour. Take it to the human before briefing a fix for PR #71. A heartbeat alone cannot
justify the existing contract comment. Keep call settings on their current revision plan in every option.

## What the two reviews establish

[Accepted design](revision-design.md) §§1, 3, 5, 7 and decisions D-053, D-092 and D-093 are the baseline.
In `b626fe9..c71c45b`, `consent/revision.ts` stores the last marked projection per friendship and viewer
account, shared by that viewer's sessions. Let X be warmed up, mine on, mutual false and Y differ only in
mutual. Start with X at 3. Assume no push reaches the viewer.

| History | Next REST read after silent revoke |
|---|---|
| No mutual period, or Y never marked or received | X at 3 |
| Y marked at 4, lost in transit | X at 5 reveals a missed mutual period |
| Y received and applied at 4, mark missing | X at 3 is discarded, leaving mutual true |

F-T-028-301 and 602 reproduce the middle row with a frozen connection, closing socket or full buffer.
In 601 the last socket disappears while `markFriendMutual` waits for locks. In 607 a GET closes **before**
mutual even begins, yet the handler marks Y. All precede the short recording-to-send race in D-093.
The last row is the 302/606 mutant. A GET while still mutual would mask it by repairing the mark.
The mirror case starts at Y. A lost GET marks X during a silent revoke, then re-enable restores Y.
With neither notification delivered, the next read of Y at +2 discloses the revoke however late it arrives.

These last two histories are indistinguishable at the server if the receipt can also be lost. The app cannot
both apply every proposed number immediately and rely on that number alone to order future replies.
M1 permits lost events, pushes and restarts. REST resync on connect, reconnect and foreground must work
in either history. The ordinary arrival of a delivered re-enable or mutual push already conveys information
(§1 fact 5). None of these options sends a revoke, exposes the friend's raw toggle or changes pushes.

## 1. Mark on send with stricter liveness

Cheap slice 2 hardening. Check the authenticated session, OPEN, buffer budget and fresh challenge response
after acquiring locks, just before marking. Check HTTP abort and premature response close for GET and PUT.
Bound lock waits, keep network waits outside transactions and retain per-socket send authorization.
For 603 capture the actual candidate revision **and** projection at enqueue. Under both account locks drop
a mismatch even when mutual again. Recomputing a new label for an old job produced [5,4,5] instead of [4,5].

With pings every P and timeout T, a monotonic cutoff measured from the last answered challenge's **issue**
time can limit evidence age at the check to P + T (e.g. 5 + 2 seconds). A fresh per-send challenge can
reduce that age to T. Timer callbacks alone can run late. Neither bound covers commit, queued authorization,
HTTP delivery or app receipt. A peer can answer pings while losing app data. Even a single lost response
leaves a permanent mark. An ACK timeout cannot safely undo it because the ACK itself may be lost.
There is **no finite privacy bound**. Accepting that extra disclosure would widen D-093.

Test 301/601/602/607 before and after the cutoff, then drop the frame just after a good pong, lose an HTTP
response after commit and restart before dispatch. Check the same projection much later. The latter losses
still distinguish the histories. Gate 603 and revoke before dispatch (302/605) independently of timers.

## 2. Confirm receipt before assigning a final revision (recommended)

A bare `lastAppliedRevision` on the next request fails 606 if missing or delayed. Worse, from X at 3 two
concurrent offers of Y and mine-off could both claim 4. A guessed ACK for 4 could probe for unseen offers.
Reserving 4 permanently on issue restores the leak. Use a two-step exchange instead.

1. **Slice 1, shared.** The orchestrator adds a strict consent offer (projection plus opaque receipt) on
   GET, PUT, own, warm-up and friend events. Any derived revision there is provisional. Add an authenticated
   REST POST under the friendship with strict body `{ receipt }` and a committed `{ revision }` reply.
   Prefer REST because `delivery.ts` closes on inbound socket messages and REST must work without a socket.
   Keep receipts out of URLs, pushes and logs. Use distinct offer and confirmed schemas so old clients
   cannot apply provisional numbers. Expand with a versioned opt-in, migrate backend then mobile, and
   tighten only after fixture tests cover both steps. Never mark legacy hint traffic.
2. **Slice 2, backend.** Make offers side-effect free for the watermark. Bind an unpredictable, expiring
   receipt to the authenticated viewer, friendship, exact offered projection and a private base generation.
   For example, use a sealed, fixed-size receipt and a fresh random generation per viewer row. Never expose
   a counter of offers. Freeze queued candidates and check eligibility at send, including 603 (track own
   writes internally even before ACK). Drop obsolete jobs without relabelling. Keep T-025 lock order
   and a short lock timeout. Never await an ACK inside a transaction or delivery worker.
3. On POST, check authentication, active friendship and receipt under the same locks. If the generation
   matches, commit the **received snapshot** at the old revision for equal value or old + 1 otherwise.
   Rotate the generation even on equality, invalidating every competing offer from that base. Only this
   transaction assigns a final pair. A replay, conflict or expiry requires fresh REST sync. Never advance
   twice. Equal-value rotation matters when a newer X read wins before an older Y arrives. The old Y
   must lose even though X kept revision 3. Do not condition ACK success on whether mutual is **still**
   true. That would turn a delayed ACK into a probe for withdrawal.
   The reply confirms historical receipt only and grants no call permission.
4. **Slice 3, app.** Validate and retain the offer, ACK it and apply only the matching committed pair if
   newer. Discard delayed lower or equal confirmations. Serialize confirmations per resource, coalesce
   conflicts into a fresh GET with backoff and keep ambiguous writes checking until a fresh confirmed read.
   Never hold a pending disable for an ACK or replay a successful PUT to recover a lost ACK. Defer idle
   detached work until attach, ignore events during sign-out and retain M1 REST resync.

Lost offer or lost POST before commit leaves X at 3. Lost POST reply after commit can yield X at 5, but
the account already received Y to return its receipt. This proves access to the payload, never screen
display. Another session can observe that step, as in §1. The backend learns receipt timing. The friend
gets no receipt signal. Unreceived cycles never change the base. A delivered snapshot can still be stale
until resync, just as under M1. Cost is an extra round trip and locked write per confirmation, receipt
management and conflict retries across sessions. This needs a new contract review and mobile test agreement
for direct event application, detached behaviour and request counts. D-092 authorizes only its listed edits.

Test both rows of failure above with loss before and after each commit, including PUT echoes and warm-up.
Race two sessions from one base, reverse ACK replies, replay, forge, expire, cross viewers, block and
re-friend. Assert one value per committed revision and convergence after quiescence. Compare hidden cycles
with no cycle, including while mine is off. Run 301–302 and 601–607 with separate socket streams (604),
reproduce 606 with confirmed Y then revoke **before** GET, and also lose its ACK. Keep the original probes
read-only. Port failing schedules first and test mutants for premature mark, stale job and unconfirmed apply.

## 3. Fewer revision sources

- **Only GET marks, events and PUT results are hints.** Less delivery code, more REST reads and mobile
  ordering work. This fits M1 but breaks direct application and still leaks through 607 or a lost GET
  response. Drop all events, abort the GET on either side of commit and compare reconnect results.
- **D-091(c), no consent revision.** Removes this numeric channel completely and fits M1. Lowest backend
  cost, but restores hint verification and its ordering risks. Reopen D-053/D-092/D-093, revise shared
  schemas and fixtures and fix mobile ordering before enabling the toggle. Test delayed echoes (F-T-018-303),
  detached changes, prompt disable and idle detach (F-T-023-3/5/101), lost writes and foreground resync.
  Keep these safety checks for the receipt design too. Neither alternative is an approved slice 2 fix.
