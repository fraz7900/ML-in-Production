# T-052 E6 part 2, slice S2: the call facts in a report, and the profile step

Design: `e6-design.md` (revision 3a), sections 5, 6 and 9, and the ledger entries of 2026-12-27 (18:20 to 19:28). Work rules: section "Both" of `e6-s1-t1-brief.md`, unchanged, with two differences: here a migration is part of the work, and the base is the reviewed head of S1 (I name it in the go), not main.

S2 was one slice. It is now **two pull requests, stacked**, because it touches two different things and T2 needs only the first:

## S2a: `agent/T-052-s2a-call-facts` (CRITICAL: `safety/**`; at most 200 lines)
A report about a call keeps its own copy of four facts, as a report about a message keeps its text, so that the call can be erased later.
1. Migration 043: four columns on `reports`: kind, when, answered, who called. "When" and "answered" mean exactly what `staff/report.ts` reads today (`COALESCE(accepted_at, created_at)`, `accepted_at IS NOT NULL`). Checks: all four or none; only with a `call_id`; the caller is the reporter or the target. Existing reports with a call are filled from `calls` in the migration.
2. `POST /v1/reports` writes them from the statement that proves the call is this pair's (one read, as for the message). The reply and the refusals stay as they are.
3. The staff screen reads the copy. What it shows does not change while the call is there; and it is the same when the call row is gone (test: delete the call by SQL).
4. Map entries for the four columns, with their statistics word.
Not here: refusing friend calls by the line (T2), the third answer (T4), erasing calls (S5).

## S2b: `agent/T-052-s2b-profile-step`, from S2a (CRITICAL: `safety/**`, `auth/**`; at most 350 lines)
1. Migration 044 on `accounts`:
   - `used` (`no`, `answered`, `reached`; `no` to begin with), `profile_erased_at`, `erased_at`.
   - `terms_version` may be empty, but only together with `profile_erased_at`.
   - A check: with `profile_erased_at`, every column that the map marks "emptied" is empty and every "reset" column has its one fixed value. A check: `erased_at` only with `profile_erased_at`.
   - The index of design section 9 for accounts not yet erased.
   - `bio` is emptied to `''`, `interests` and `languages` to empty arrays. Propose the fixed values of the reset columns in your read-back; `call_settings_revision` must be at least 1.
2. **When an account is due**, once, as SQL in `safety/erase/ended.ts` beside the rule for chats: end = the earlier of `account_erasures.asked_at` and `accounts.closed_at`; due 720 hours after it; work may begin 48 hours before that, i.e. 672 hours after the end. Measured by the line (the line is the clock minus 48 hours) AND by the database's clock at that statement, as `dueForChatEraseSql` does: a clock that was wrong once must not make anything due early.
3. **The profile step**, a function for one account in `safety/erase/`: takes the account key with `lockAccountForStatus`, short limits as in `chat-step.ts`, one statement that checks "due" again, empties the row and sets `profile_erased_at`. A second run does nothing. A barred account whose person asked for the deletion is due too: `status`, `suspended_until`, `status_reason` and `install_hash` stay as they are, and a later lift closes it as today.
4. **`used`** (356): the step sets it in the same statement, from what today's question in `auth/replace.ts` sees, before `profile_set` is reset. `reached`: the profile was set, or it sent a request, or one it received was accepted. `answered`: it only declined one. It is only ever raised, never lowered. The question in `replace.ts` then asks what it asks today OR the column, with today's difference for closed accounts (declined counts only while the account is not closed). A report by the account goes on being asked from `reports` and does not raise the column: today it counts only while it is kept.
   Test: the answer of the question, and the number of the limit, are the same before and after the step for every kind of account that today's rule distinguishes.
5. Map entries; the note about `terms_version` in the map is no longer true: correct it.

**The step has no caller in `src/`.** `ERASING=all` stays refused; the loop, `check` and `dry-run` learn of it in S6. Say so in one line at the top of the file.

## Both
- Red first: for each slice, commit the tests that fail for the right reason before the repair.
- Faults to plant, at least. S2a: "when" taken from `created_at` only; caller and called swapped; the fill of old reports left out. S2b: clock without line; line without clock; 720 hours counted from the later of the two times; `used` computed after `profile_set` was reset; `used` lowered by a second run; the step without the key; a column left out of the check.
- Look for: who writes to an account row that is closed (a write that fails on the new check would be a fault of ours); the notice of migration 005 on changes of an account; the lock-site list for the new use of the account key; tests that insert accounts without the new columns.
- Lock time of the migrations on a filled table: say for each statement whether it reads or rewrites the whole table.
- **Checks:** `src/safety/**`, `src/auth/**`, `src/staff/**`, `src/lock-sites*.test.ts`, `src/erase-migration.test.ts`, every test whose name holds "migration", typecheck, lint. I run the whole server suite.
- Read-back for both slices at once: five lines, and at most 15 lines of plan. Then stop for my go. After S2a: push, report, and go on with S2b without waiting for the review.

- Added 2026-12-27 (F-T-052-1241): after README.md line 479 (what a report keeps) add two sentences: a report of a call also keeps its kind, time, whether it was answered and who called; deleting a call writes them.
