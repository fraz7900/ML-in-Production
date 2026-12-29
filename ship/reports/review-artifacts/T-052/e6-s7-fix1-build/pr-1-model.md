test: the model of the erasing job, its clock and its commit watcher (T-052 S7, 1 of 3)

`safety/erase/test-s7-model.ts` (349 lines) and `safety/erase/s7-verdicts.json` (49 lines, the table of columns). Tests only, no product code.

The table is a data file because two older static guards read every `.ts` file that is not a test for a second definition of an ended pair, and a list of column names looked like one. The guards are unchanged.

One older guard reads JSON too: `email-confirmed-at.test.ts` now lists `s7-verdicts.json` among the files that may name the column, because the table holds expected verdicts for a test and no running code uses it.

Invitation codes follow the later rule (F-T-052-906, 940), not the sentence of design section 5.5: a code in its time does not hold up the end; one that ended over 25 hours ago does.

When a request or a profile is erased, `used` follows the backend README's "Used" rule. The model computes the expected mark from what was there before and asks for exactly that.

- A model of what must be there, gone, or either, built only from what the test did and when. Every expected time is a number written here with its section of the design; nothing is imported from the product and nothing is taken from `map.ts`.
- Every "either" has a reason and an end in hours, after which the row is due.
- A verdict for every column of every base table: a new table or column turns the test red.
- A watcher that compares whole rows after every commit of the job: what stays is unchanged, nothing new is written, nothing goes before its time. It also looks after every statement outside a transaction; what it cannot follow stops the test with a word.
- Time: nothing waits and no clock is changed. The stored times of the test's own schema are moved back inside one transaction, and the same function proves that nothing but times changed. `sessions` and `staff_log` are not moved.
- Not covered: practice calls (their switch stays off).

Independence: third author. Read before the model was written, to drive the job: `loop`, `line`, `ended`, `queue`, `all-queues`. Read after it was green, to plant faults and to check a red: the step files, `chat.ts`, `auth/invitations.ts` and two migrations.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
