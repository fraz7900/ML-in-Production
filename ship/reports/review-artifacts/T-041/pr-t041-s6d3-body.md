## T-041 S6d3: the open points of the yes

Stacked on `agent/T-041-s6d2-real-livekit` (9b0e0573), with `agent/T-041-s6e2-shown-a-day` (e5bf6643) merged in. A test that parks a create now gives it a longer budget than the product's 2 s (`test-create-budget.ts`; the product's budget stays).

### What this brings for users
Nothing yet: practice calls stay switched off.

### What changes
- **2177:** a repeated yes now has the same limit of 3 s as the first one (one changed call in `talk/accept.ts`).
- **2176:** the comment and the README say that such a 503 may, rarely, hide a stored yes (the time ran out in the COMMIT), and that the repeat then gives the same call. The text of S6c1c says that 2044 was fixed for the first yes only.
- **2192, 2188, 2190 (tests in CI):** the set-up of `accept`, `routes`, `end` and `block-closing` tests has 60 s; a half with a closing whose yes answered 503 is run again with new people, at most three times; the old request of the sweep test is 58 s old.
- **2178, 2189, 2191 (tests):** the limit is held from both sides (the yes alone takes more than 2.5 s and less than 4 s); behind a block, a closing and a friend's ring the tests say what waits; a late yes behind a create of either person is forced.

### Faults
| Planted | Result |
|---|---|
| a repeat without the limit | red |
| a limit of 4.5 s; of 2 s | red |
| the request row locked before the keys | red |
| the yes takes no row lock | red |
| the key of all closings held elsewhere for 3.3 s | green: the half is run again |
| the same, and no second try | red |

### Results
- At the head `d4d34c3b`, run by the orchestrator: full backend suite 2537 passed, 10 skipped (181 files); `test:e2e` exit 0.
- Before the merge of S6e2: the accept tests 99 of 99, then `accept-beside` 32 of 32; typecheck and lint clean.

### Limits
- A repeated yes on a machine that stalls for 3 s now answers 503 where it waited before.
- The two tests of the limit allow 2.5 to 4 s for a limit of 3 s.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
