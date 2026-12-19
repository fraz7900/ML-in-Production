# T-023 slice 1 (PR #46, 08d4877): design consultant verdict on the four undocumented choices

Design consultant (Opus), fresh read-only consult, 2026-12-19. Saved by the orchestrator verbatim from the agent's
final reply.

I confirm choices 1 and 3 (choice 1 needs one more case added). Choices 2 and 4 need changes: a hung read can block a
later disable forever, and a detached resource retries a failed read in a tight loop while offline.

**1. Hints kept as a set: confirm, with one addition.** The set, the rule that a reply skips the read only when every
held hint matches it, and holding an event that equals the cache while another hint is held all fix both F-T-018-303
traces.

- The gap: `receive()` still drops an event equal to `confirmed` when there is no write, no doubt and no held hint,
  even if a read is in flight (`resource.ts:125`). Example: `confirmed` is OFF and a refresh GET captures ON. Another
  session sets OFF, but its ON event is late. The OFF event arrives, equals the cache and is dropped. The GET's ON is
  then accepted, and the late ON event is dropped because it now equals the cache. The screen shows ON with no
  "checking" while the server holds OFF: a stale overwrite.
- The fix: treat "a read is outstanding" as not idle, so the event is held and the earlier read must match it or be
  discarded.

**2. A read the resource owes goes before any pending write: change, add a bound.**
- Can a hung read block a later disable forever? Yes. `src/api/client.ts` has no request timeout. While a verifying
  read is pending, `drain()` returns at `freshEnough` and again at `verifying > 0`, so even an accepted refresh read or
  an attach cannot release the queued disable.
- That breaks "no lost reversal" for consent, which is safety-relevant. The design does not require reads to go first;
  only A2's `gets` count needs it. So keep the read-first order, but bounded.
- Bound: a write waits for an owed read at most `VERIFY_WAIT_MS` (5 s, the same as `SIGN_OUT_DRAIN_MS`). After that,
  the read stops holding back writes and stops counting as the fresh-enough read. The pending entries go out. The late
  read is discarded by rule 3 (the epoch changed), and one fresh read follows the write.
- Test: using `spec.schedule`: the read never answers; after 5 s the disable is sent; the read's late answer is
  discarded; one fresh read follows the write.

**3. A settled write cancels the backoff timer: confirm.** It stays bounded because the implementer must keep:
`retryDelay` is reset only by an accepted read; every settle, including an ambiguous failure, retires the entries it
sent; writes and reads cannot alternate without a new intent. If ambiguous failures ever stop retiring their entries,
this choice turns into a tight write/read loop while offline.

**4. `dispose()` is detach-only: change.** Detach-only is right (section 1; A1 needs it), but retries are unbounded
while detached:
- `detach()` cancels the timer and `backOff()` refuses to schedule while detached. A failed verification read then goes
  `readFailed` -> `drain()` -> `read(true)` at once, repeating with no delay while the device is offline. This breaks
  "bounded retries".
- Fix: backoff applies whether or not the resource is detached, and `detach()` does not cancel the timer.
- Stop condition: `ConsentToggle` builds a new `ConsentSync` per mount and there is no session scope until slice 2, so
  a detached resource with no pending entry and nothing in flight starts no new request until it is attached again.
- Smaller point: `receive()` should record hints while detached if a write is in flight; otherwise that write's reply
  confirms without the F-T-018-303 check.
- The new `resource.test.ts` case "detach cancels the timer" asserts the current behaviour and must change with this;
  it is new in this PR, so changing it is not weakening an existing test.

**Proposed client-sync.md sentences**
- Section 2 table, replace the `hint` row: "| `hints` | the distinct unverified event values since the last accepted
  read (a set, rule 4); never shown as a value, never used to retire an entry |"
- Rule 4, new bullet after "Idle": "- Hints are a set: every distinct event since the last accepted read is held. A
  reply stands in for a read only if it equals every held hint; otherwise one read is queued. An event equal to
  `confirmed` is dropped only when nothing is in flight, no read is outstanding, the resource is not uncertain and no
  hint is held; otherwise it is held too, and a read sent before the newest event is accepted only if it equals every
  held hint (F-T-018-303)."
- Rule 3, append: "A read the resource owes (verification after an ambiguous write, or a held hint) is sent before any
  pending write. The write waits for it at most `VERIFY_WAIT_MS` (5 s); after that, or when the read fails, the pending
  entries are sent, the late read is discarded by this rule, and one fresh read follows the write."
- Section 4, append to the "verification read fails" bullet: "A settled write cancels the backoff timer and the
  verification read is sent at once. Only an accepted read resets the backoff delay. Every settle (success, refusal or
  ambiguous failure) retires the entries it sent, so without a new intent the write-and-read cycle never repeats faster
  than the backoff."
- Section 1, append: "Detaching a view stops notifications only: pending entries, in-flight requests and owed reads
  still complete, and failed reads keep their backoff. A detached resource with no pending entry and nothing in flight
  starts no new request until it is attached again or its scope closes."
