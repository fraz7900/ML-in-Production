# PR #106 round 2 (Opus): F-T-028-1962, seed a cannot finish inside phase A's 16-choice cap

Page at ba558b7, `projects/yaarian/apps/mobile/docs/client-sync.md` 11.4:
- Choices include script actions, `serve(x)`, `deliver(x)`, `echo(Wn)`, `lose`, `timeout`, a join.
- "Phase A takes choices with budgets per schedule: at most 1 fault, 1 join and 16 choices."
- "Phase B, the reliable drain, starts when no choice is enabled" (so phase A runs until nothing is enabled).
- "A schedule that reaches the 16-choice limit fails."
- Layer 3: "Each seed is reached at cost 0"; after the seed, the default choice is the oldest enabled one (still phase A).

## Seed a (1821 r3), as written in the seed table: 13 choices

| # | choice | effect under R1-R11 |
|---|---|---|
| 1 | `flip(false)` | W1(false) sent |
| 2 | `serve(W1)` | commits off; `echo(W1)` becomes enabled (never taken in the seed) |
| 3 | `resync` | doubt marked at the trigger; G1 sent |
| 4 | `serve(G1)` | snapshot at generation g0 |
| 5 | `deliver(G1)` | read job; P1 sent |
| 6 | `serve(P1)` | P1 commits, generation rotates |
| 7 | `deliver(W1)` | reply OFF, reply job queued behind P1 |
| 8 | `flip(true)` | foreign = 0, slot free: W2(true) sent |
| 9 | `serve(W2)` | commits on |
| 10 | `echo(W2)` | event job queued |
| 11 | `deliver(W2)` | the echo is promoted to W2's reply job |
| 12 | `deliver(P1)` | G1 verified, doubt cleared; P2 (W1's reply job) sent |
| 13 | `flip(false)` | R7: W3(false) sent at once |

## Choices still enabled after #13 (phase A must take them; no fault is needed)

`echo(W1)`; `serve(P2)`, `deliver(P2)` (it conflicts: P1 rotated the generation, so R4 repeats a read at once: at
least `serve(G2)`, `deliver(G2)`, `serve(P)`, `deliver(P)` more); `serve(P3)`, `deliver(P3)` (W2's receipt);
`serve(W3)`, `echo(W3)`, `deliver(W3)`; `serve(P4)`, `deliver(P4)` (W3's receipt).

Lower bound without the conflict repeat: 10 more choices, 9 with the single allowed join. 13 + 9 = 22 > 16.
Even dropping both echoes (they are enabled choices, so phase A cannot drop them without a `lose`, and the fault
budget allows one): 13 + 6 = 19 > 16.

So the seed itself reaches the 16-choice limit with work pending and "fails" under 11.4 for every implementation,
correct or not. The same holds for any seed whose written trace plus its mandatory completions exceeds 16 choices.
This is the F-T-028-1922 defect class (an acceptance test that cannot pass by construction) moved from S1 to layer 3.
S1 itself fits (the counting model's longest schedule is 13).

Fix options: count the 16-choice cap from the end of the seed trace (budget for deviations only), or end phase A
at the seed's last choice plus d deviations and hand the rest to phase B, or raise the cap per seed to the
seed's length plus a stated margin.
