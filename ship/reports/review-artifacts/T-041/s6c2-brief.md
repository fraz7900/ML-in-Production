# T-041 S6c1c and S6c2: the yes beside everything else

The three slices S6c0, S6c1a and S6c1b passed their review (`data/reviews/t041-s6c0-opus-r1.json`, `-s6c1a-`, `-s6c1b-`; probes and faults in `ship/reports/review-artifacts/T-041/s6c-opus-r1/`). The code makes exactly one call in every order tried, but of 22 faults planted in the yes and its repeat the tests noticed 3. Two slices, one after the other, in your folder. One reviewer looks at both.

## S6c1c, the open points (branch `agent/T-041-s6c1c-open-points` from `01622cff`, about 280 lines, mostly tests; past 350 tell me)
1. **2071, 2044:** the first yes gets a limit of 3 s (`change(pool, …, 3_000)` as the reviewer tried): then 503, nothing stored, the app may repeat. A block and a closing behind it are stored within about 3 s. The README sentence follows (with 2061). The limit is a named constant.
2. **2086 first of all, because of CI:** a double tap during the room's making may get 503 and then 200 at the repeat: that stays (the app repeats a 503). The test forces the order and expects exactly that.
3. **2087:** a repeat whose sign-in ended while it waited answers 401.
4. **2088:** the sweep for the two also when making the room throws.
5. **2074:** a request that ran out and that the contract refuses: the end is stored, the yes answers `conflict`, the fixed word is logged, as in S6c0; the same for cancel and "not now".
6. **2072, 2073, 2089:** a test for each fact behind the INSERT (a table over the facts, the restriction with it), `accepted` told only after the COMMIT, the limit to one person, the five faults in the repeat. The reviewer's faults (`faults.mjs`) all turn a test red; name those that you leave out, with the reason.
7. **2075:** `PRACTICE_CALL_MINUTES` and the `TALK_*` settings in the backend README, one line each.

## S6c2, the orders (branch `agent/T-041-s6c2-yes-beside-others` on top, about 330 lines; past 400 stop and show me the cut)
Design `t041-s6-design.md`, section 12, tests **7** (the accept's half), **8**, **10b**, **13**, each with its named mutant; sections 9 and 10. Orders forced with locks and seen in `pg_locks`; take the reviewer's `orders.probe`, `rounds.probe` and `step6.probe` as a start, not as they are. Not yet covered by anybody in a forced order: **closings and creates beside a yes**, several closings queued behind one, a friend's ring for a shared person in every role. If a test shows a real hole: stop and show me before you change `talk/accept.ts` or `calls/practice-start.ts`.
What test 7 or 8 already have elsewhere (S6a1c, S6b1, S6b2) is named in the text, not written twice.

**Both:** CRITICAL. No change in `packages/shared`. Deliberate faults planted while loading, `--fsModuleCache=false`. Checks, commands (no heredoc, no variable in a redirect, no `git show … >`), scratch, texts (`data/pr-t041-s6c1c-body.md`, `-s6c2-body.md`) and finish as before; all lock scans before every push. The full backend suite and `test:e2e` once, on the head of S6c2 (look before AND in the middle whether another suite runs).
If design and code contradict each other: stop and show me both.
