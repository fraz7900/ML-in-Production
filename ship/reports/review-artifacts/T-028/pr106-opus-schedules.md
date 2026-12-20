# PR #106 (client-sync.md section 11, D-126) at 89327fd: Opus second review, schedule traces

Vocabulary and cost model are the page's own (11.4): enabled events sorted by (request send order, kind: serve, deliver,
lose, echo, timeout), script actions last; choosing the k-th enabled event (0-based) costs k.

## Do the rules close 1822 and 1821? Yes.

1822 (`s3-r3-astra-95.test.ts`, `s3-r3-astra-ui.test.ts`): C = on, mutual, rev 1. `resync` (G1, seq 1), `serve(G1)
deliver(G1)` (OFF offer, P1 queued), `load` (G2, seq 2), `serve(P1)`, then the join `deliver(P1) + lose(G2)`. R2: when
P1 settles, `flying` = {1, 2} joins `applying`; G2's failure removes only 2; `applying` = {1} keeps `checking` true
until G1 applies rev 2. No verified publish of rev 1 after P1 settles: closed.

1821 (`s3-r3-astra-94.test.ts`): the page's named schedule. After `deliver(W2)` (promoted echo) rho = {on, r2, at = 1}.
`deliver(P1)` is G1's confirmation (seq 1): R6(b) needs seq 1 > rho.at = 1, false, so rho stays. Independently R5 never
retires a turn-off by value, so the final `flip(false)` is sent: PUTs [false, true, false]: closed. The Opus 1901 probe
(`s3-r3-opus-94.test.ts`) also holds: the promoted ON's confirmation is not rho's receipt (r2 is the newer OFF), so
rho = off and the final enable is sent ([true, false, true]).

## F-T-028-1921: a pending turn-off is "verified" and R4/R8 compute the call action from C alone

Schedule: C = on, mutual, rev 1; `flip(false)`; W1 not answered. Q empty, D none, applying empty, so R4 gives
`checking` false; R4 ("computed from C alone"), R8 ("a function of (C, checking) only") and the 11.4 check ("equal
f(C) otherwise") then require note = "you can both call" and canCall = true while the user's toggle shows OFF and the
turn-off is in flight (after serve(W1) the server already holds mine = off). 8a20bf1 hides both through
`optimisticConsent` (`ConsentSyncV2.build`). `pr106-opus.test.ts` 1921 asserts the current behaviour, then the page's
check: the last assertion fails on 8a20bf1 (canCall false, f(C) true). So the page's own acceptance check rejects the
correct behaviour, and an implementation that passes it shows a stale "both on" with a Call action after a turn-off.
Same shape with S2 (friend event served before my PUT OFF, confirmed after it at a higher revision): C = on, mutual,
the PUT OFF still in flight, nothing unresolved: verified "both on".

## F-T-028-1922: S1 in full mode cannot meet its own length bound or budget

R3/R7: a lost read marks doubt and backs off; `fire(backoff)` is a choice and sends one more GET. In full mode every
choice is explored, so `resync serve(G1) lose(G1) fire serve(G2) lose(G2) fire ...` (3 choices per round) reaches 24
choices with a GET still pending: "no schedule hit the length bound" fails by construction, and the subtree grows
without limit below the bound. `pr106-opus.test.ts` 1922 runs this loop on 8a20bf1 (entered through a lost
confirmation, because 8a20bf1 does not yet doubt a lost non-verifying GET; under R7 the first lost GET enters it):
one more GET per round, still `checking` after 24 choices. The 508 counting model (reproduced exactly by
`pr106-opus-count.py`: two GETs served then delivered or lost, FIFO POSTs served then delivered or lost, or dropped,
script actions interleaved) has no timeouts, no conflict repeats (two overlapping reads: the second POST conflicts
and R3 repeats at once), no backoff fires and no joins, so it is not S1's count.

79,081 was not reproduced: with the friend event as a third script action whose offer queues one POST the model gives
29,717; with the event as its own chain (serve, deliver or lose, POST) it gives 269,076 (both in the script output).
The page does not define the event's sub-model, so the number cannot be checked.

## F-T-028-1923: the bounded scenarios do not reach the failure classes they are named for

S2 (d = 3), the page's own 1821 schedule. Lower bound on cost, counting only W1's deliver and lose ahead of each
choice (echo ignored):
1. `flip(false)`: only enabled event: 0.
2. `serve(W1)`: index 0: 0.
3. `resync`: behind deliver(W1), lose(W1) (and echo(W1)): >= 2.
4. `serve(G1)`: behind deliver(W1), lose(W1): >= 2.
5. `deliver(G1)`: behind deliver(W1), lose(W1): >= 2.
Already >= 6 > 3 (>= 9 with echo). The 1821 class (a read served after my write, confirmed before my next write is
served, delivered after its echo is promoted) needs several out-of-default-order deliveries, so d = 3 explores none
of its neighbours; only the replayed named schedule covers it. Rounds 1-3 each failed on such a neighbour.

S3 (`C` = off, friend on; `friend(off) friend(on) flip(true) flip(false)`): script actions keep their order, so both
friend actions run before `flip(true)` is sent. With mine = off at the server, `friend(on)` does not make consent
mutual, so (11.4 harness rule) no friend event offer is ever issued: `foreign` is 0 in every schedule and the
enable-waits-for-foreign rule (R5) and R8 for a foreign offer are never exercised. Any implementation passes S3.
