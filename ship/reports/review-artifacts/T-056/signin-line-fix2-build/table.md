# T-056 signin-line, narrow pass after round 2 (D-624, D-626), 2026-12-29

Builder: Sonnet 5.6. From `f078256271dedf2379296ab5971b0fa38cae688d` to **`651702f5a89fe2661aa2eee442466be7f3f71256`** (pushed). Two commits: tests, then the change.

| Point | What was done | Today's code before the change | Fault that turns it red (`faults.log`) |
|---|---|---|---|
| 1. 740, the rest | `#wait` reads the clock once: `end = min(deadline.expiresAt, now + waitMs)`; the timer runs `end - now`; the word follows from the smaller one | red (the overdue waiter was looked up) | clock read twice |
| 2. 800 T1 | handover refuses by the request's own deadline, with the timer's word | green | ignores own deadline; always the pool's word |
| 2. 800 T2 | an overdue waiter is not one of the turns | green | overdue counts as a turn |
| 2. 800 T3 | a refusal outdates every running lookup of its key | green | marks only the first |
| 2. 801 T4 | three more cases in the second look's test: closed, banned, database cannot be read | green | not at closed; not at banned; forgets when unreadable |
| 3. the number 8 | a test with the server's own numbers | green | 7 in front; 9 in front |

No existing test is weaker: one gained cases, the others are new.

## Size
90 added lines over `f07825627`: tests 85, product 5 (`auth/sign-in-line.ts`, 5 added and 5 removed; the unused import `remainingMs` went).

## Checks at `651702f5a`
- Named groups once together: 23 files, 408 tests passed.
- `sign-in-line.test.ts` 20 times: 30 of 30 each time.
- Shared build, typecheck, lint: exit 0.
- Planted faults, new and earlier: 40, each turns a test red (`faults.log`, `mutants-fix2.mjs`; 42 tests in the two files).

Checks and faults ran on the tree that was then committed. No dcg refusal, nothing installed, nothing deleted, no PR, no push to `main`. Own database `yaarian_t056sl_test` on 5433, dropped; `yaarian_t056sla_test` is the reviewer's and stays.

802 is not part of this pass.
