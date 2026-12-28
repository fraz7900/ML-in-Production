T-052 E6 part 2, slice T4: ask staff, and say "not stored", when what was there may be erased

## What changes

- **A third answer before a report is read (`cannot_tell`).** It is asked only when the first question (`you_know_them`) does not fire: a profile of one of the compared accounts is erased. Compared are the reader's own accounts and every account of the reporter's and the reported person's phone. No date is compared, and no block against the reader is looked at.
  - Words: "What was between you and these people may be erased, so we can't tell whether you knew them. Do you want to open it? Type yes:"
  - "yes" reads the report (log line first, as before). Anything else goes to `declineReport`, which now accepts this question and writes `refused`.
  - A reader without an account of their own is not asked.
- **The friendship line.** Where there is no friendship row and a profile of the two people's accounts is erased, the report says "Whether the two were friends is not stored any more." instead of saying they were not friends. A row that is still there is shown as before.
- **Interests and languages (F-T-052-1402).** For a reported account whose profile is erased the report says "not stored any more", not "(no text)". A copy of the bio or message kept in the report is shown as before.
- One function (`anyErased`) answers both the question and the friendship line. The view stays strict. Nothing new is stored: no column, table, migration or log note.

A reader who has an erased older account of their own is asked on every report that does not raise the first question. This is intended: it asks too often rather than too rarely.

## Commits between the statements

The questions and the read run in one transaction, in several READ COMMITTED statements: (a) friendships and the reader's blocks, (b) erased flags, then the view (friendship row, then the erased check).

This relies on one assumption the last step (S6) must keep: it deletes a friendship row only after the profile step has committed.

- Row deleted before (a): (b) sees the erasure, so staff are asked.
- Row seen at (a): the first question is asked.
- Profile step commits between (a) and (b): staff are asked (more cautious).
- After a confirmed read, row deleted before the friendship query: the line says "not stored"; deleted after it: the row is shown.
- Profile step commits between the view's profile query and its erased check: a pair that was never friends can read "not stored" (more cautious).

## Tests

`src/staff/asked-erased.test.ts` (new): both clock cases, each way to an erased account (including older accounts of the same phone), the first question's precedence, blocks, a row deleted through a second connection, yes/no/Enter with their log lines, the four friendship lines, the interests line, and the terminal at 160 and 80 columns.

Existing tests:
- `k3f-repro`, `k3g-closings`, `k3h-missing`, `truth`: type-only casts, because the view's `friendship` type gained `"not_stored"`. Runtime assertions are unchanged.
- `read-shape`: now passes `confirmed: true`, because its marker fills `profile_erased_at` on every account. Its expected answers are unchanged.

## Checks

- `vitest run src/staff/ src/safety/ src/lock-sites` (2 workers) at `985b15b2`: 1222 passed, 1 failed (`read-shape`, fixed in the next commit). Lock scan: 73 lock sites, 0 S0 violations.
- After that one-line test fix only `read-shape`, `asked-erased` (24/24) and `settings-list` (8/8) were rerun.
- Typecheck and lint pass.
- Not run: the whole backend suite, shared and mobile tests, `scripts/check.sh`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
