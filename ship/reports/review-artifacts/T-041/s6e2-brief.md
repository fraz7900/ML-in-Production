# T-041 S6e2: at most 30 shown practice requests a day for one person

Nobody should be flooded with cards. Beyond `TALK_SHOWN_PER_RECIPIENT_PER_DAY` (30, an assumption) shown requests in 24 hours, further ones to the same person are stored but held; the asker cannot tell it.

**Read:** `ship/reports/review-artifacts/T-041/t041-s6-design.md` sections 3, 5 ("Limits"), 7 (the last line about the index), 8, 11 (S6e2), 12 test 6b (its last case), 13 row S6e2.

**Branch:** new `agent/T-041-s6e2-shown-a-day` in your folder from `00a94fb6`; **first commit:** the ordinary merge of `10470d80` (the yes, S6c1c and S6c2; tried: no conflict), then `talk/**` and the lock scans once.

1. The fact in the ONE statement at the create, under B's talk key, so that the number is exact: only shown requests count, with every ending, whoever asked; by B's account, never B's line. Beyond it: held, like every other hidden reason (the twin test gets it).
2. Configuration with bounds and one line in the README; the plain index `(recipient, created_at)` with the next free migration number (034).
3. S6f deletes 24 h after the END: show that the count is right all the same.
4. Tests, each with one deliberate fault: 30 shown and the 31st held; 29 shown and two askers at once: 30 (forced, seen in `pg_locks`); held ones do not count; the 24 h; friends count too; own number of A untouched.

About 180 lines without the merge; past 250 tell me. CRITICAL (`talk/**`). No change in `packages/shared`.
Checks, commands, scratch, text (`data/pr-t041-s6e2-body.md`) and finish as before; one full backend suite at the end when no other runs, `test:e2e` once.
