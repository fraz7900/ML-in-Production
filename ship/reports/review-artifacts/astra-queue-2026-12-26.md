# Queue for the second reviewer (Astra), from 2026-12-26

Everything below has its Opus record; none may go to `main` without an Astra PASS at its head. An Astra review costs about 3 to 4 % of a seat's week, so slices are reviewed in joined groups: one reviewer, one brief, one result file and one record for EACH slice. Stop at 85 % of a seat's week. Seats: codex-work from Dec 26; codex-personal and codex-academic from Dec 29.

Order: first what a stranger can reach from outside, then what cannot be undone, then the rest of the first-test version, then practice calls, which stay switched off.

| No. | Group | Slices (base..head) | Added lines, about |
|---|---|---|---|
| **A1** | Who comes in, closing an account | T-051 contract `4ff6e61c..67f35029`; H10 `fa3b50b8..ee828a18`; T-052 E2 `4ff6e61c..fa3b50b8`, E2b `ee828a18..a405dccc`, E2c `7c7fb6df..e79eaed1` | 1,450 |
| **A2** | Deleting an account, server; suspension, server | T-053 S0 to S1c `b30d7248^..4ff6e61c`; T-052 contract `67f35029..0351ca8b`, E4 `e79eaed1..ff248933` | 1,000 |
| **A3** | Connections, too old, image | T-051 H12a, H15, H15b `a1255c39..af4b4985`; H1 to H1e `fdbfc5f8..422b2983` | 1,600 |
| **A4** | Staff decisions and the log | T-053 K1 `fa3b50b8..3fecd309`; K2, K2b `4f9a1b98..7c7fb6df`; K2c to K2e `7c7fb6df..e0d998a5` | 1,850 |
| **A5** | Staff command | T-053 S6b `4ff6e61c..98aa54ed`; K3a to K3c when they are ready | 1,800 |
| **A6** | App: suspended, sign-out, one phone | T-053 S9, S2a to S2a3; T-048 S5a1 to S5b `54abbd56..d913d17f` | 2,300 |
| **A7** | App: update, invitation, deletion | T-051 H12b, H11, H11b, T-048 S5c `d913d17f..b4df189f`; T-052 E9a to E9d, T-053 S2b `b4df189f..1c13d761` (two reviews if the seat allows) | 3,900 |
| **A8** | The joined version | T-051 J1, J1b `0a823f97..f6128ce2`, J2a, J2b | 1,200 |
| B1 | Older, small | T-033 S3f `74ecdbca`; T-047 `0e5a59a2`; T-048 S6 `d1b13879`, S7 `0ad6e3e7` | |
| B2 | Phone-test tools (no product code) | T-039 #203 `15400159`, S4.3c `e334d459`, #204 `75fe23e8`, S4.4a `7c92fdad`, S4.6 `f49fdbd0`, steady tests `245dc322` | |
| C1 to C8 | Practice calls, switched off | T-041 S5g, S5h, S5e; S6-0 to S6f; S7 P1 to P13 up to `650adb59`, in eight groups by area | large |

**What the first-test version needs before it can go to `main`:** the branch holds the practice code too, because everything was built on one line. So either A, B and C all pass, or the user decides otherwise. That question goes to the user when A is through, with numbers.

**For each brief:** the contract and the promises first; the Opus findings that were fixed, as a list, so that they are not found again; three things that Opus could not or did not try; own faults with proof that each has loaded; own test database for the server; rules for commands as in the Opus briefs; result files in the ledger's form (only the task's own ids, `decision` null, status `open`, `fixed`, `deferred`, `regressed`).
