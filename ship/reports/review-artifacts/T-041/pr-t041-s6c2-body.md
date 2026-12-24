## T-041 S6c2: the yes beside everything else

Stacked on `agent/T-041-s6c1c-open-points` (3f63486f). Tests only: one new file, `talk/accept-beside.test.ts`.

### What this brings for users
Nothing yet: practice calls stay switched off.

### What changes
Nothing in the server. No forced order showed a hole, so `talk/accept.ts` and `calls/practice-start.ts` are untouched.

### What the tests force
Each order is forced with a lock and seen in `pg_locks`, mostly both ways round.
- **Test 7, the yes's half:** block, either one got into a call, either sign-out, either bar, the switch, each while the yes waits for its row: the later state counts. "Receiving off" does not stop a yes (it decides at the create only).
- **Test 8:** cancel and "not now"; the sweep (it passes a yes's row without waiting); a block by either person; a closing of either person; three closings in line behind one yes; creates of either person; a friend's ring for a shared person as asker or asked, ringing or rung; a friend's ring that replaces an older call; a second yes that shares a person.
- **Test 13 with accepts:** 20 rounds with a block and 20 with the real closing, beside two yeses, two creates, a cancel and the sweep. The deadlock counter is checked on a deadlock made on purpose.

### Named elsewhere, not written twice
- Test 10b (a fact changes while the insert waits; the time passes while it waits) and test 10 (the late yes): `talk/accept.test.ts` (S6c1a, S6c1c). Its mutant, step 6 left out, is in those faults.
- Test 7 of the create, the sweep's own cases (test 12), an end beside another end: `talk/end.test.ts`, `talk/block-closing.test.ts` (S6a1c, S6b1, S6b2).
- Two yeses of one request at once: `talk/accept.test.ts`.

### Faults, each red
Facts read before the row (and step 6 off, which would hide it) · no row lock · insert without `ON CONFLICT` · no pair keys · receiving off stops a yes · a closing ends no request · a block ends no request · requests ended after the call in a closing (seen by the lock scan) · the sweep waits for a held row · no sweep after a yes.

### What these orders show, as it is
- Behind a closing, the yes of either side answers `conflict`, also the closed person's own: the ended request is seen before the sign-in (design section 9, step 2).
- A create of the asker beside their own yes answers `conflict`: their request still reads as open.
- A friend whose ring loses to a yes reads `receiving_off`, as for somebody who does not receive.
- After a second yes that lost, its request is still pending or already `withdrawn_call`, depending on whether the winner's sweep found the row free.

### Results
All at the head, 10470d80:
- Full backend suite: 2479 passed, 10 skipped (177 files passed, 1 skipped), with `--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`.
- `npm run test:e2e` passed (23 `PASS` lines, exit 0); `bash scripts/check.sh` passed.
- `src/talk/`, `src/lock-sites`, `src/accept-marker`: 752 passed, lock scan 62 sites, 0 violations; typecheck and lint clean. The new file passed three times in a row on its own.

### Limits
- A first yes has 3 s: a machine that stalls longer in the middle of a forced order would fail that test with 503.
- The mixed rounds are random in their order; they show no failure found, not that none exists.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
