Three pull requests, in this order. Base of the first: `agent/T-052-s6b1b-words` (`9269e00e131e6ed92ce21462e99d5577200d266e`).

---

## T-052 S6b2a1: `erase check` counts every kind of work
Branch `agent/T-052-s6b2a1-check`, head `45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3`. 536 added, 89 deleted lines.

`ERASING=all` is still refused at the start. Nothing new is erased.

- `erase check` keeps its first line (the chats) and adds, for each kind of work, what is due, what is late, the calls a
  room has held for an hour or more, the oldest age in hours, the accounts by the day on which they are due to be
  finished, and `result=ok|late`.
- "Due" and "late" are the SQL pieces of the loop's own lists and log words, not a second copy. A call that is not over
  is late although room work stands (F-T-052-1820), in the loop's words and in `check`.
- All counts, ages and clock questions are one statement, judged at one database time (F-T-052-1924).
- One read-only snapshot with a 60 s limit that ends in `erase_timed_out`. A cut connection ends in `erase_failed`
  alone (F-T-052-1881). Counts, fixed words and times only, no id.
- The report's transaction sets `jit = off` (D-400): one large statement was compiled for longer than it ran. Measured
  once with 50,000 friendships: 270 ms with nothing ended, 755 ms with 10,000 pairs ended.
- Exit 1 if a chat or an account is late, an old sign-in hash remains or the line row is missing. With `ERASING=all`
  also if a friend request, a consent or a call is late.
- `erase dry-run` is unchanged here (the second pull request).

---

## T-052 S6b2a2: `erase dry-run` says what the mode `all` would erase
Branch `agent/T-052-s6b2a-tools`, head `b3201be1e4d22614830fca660cf3e0a7121f64b7`. 335 added, 74 deleted lines after S6b2a1.

- `erase dry-run` answers for every kind what the next turn of the mode `all` would erase, counted to where that turn
  puts the line. `held=` are due calls that are left for now (not over, or their room holds them; F-T-052-1922).
  `after_the_others` are rows and accounts that wait for an earlier step; whether each can then go is not asked.
- All counts and the place of the line are one statement (F-T-052-1923).
- While the loop waits for the clock, `dry-run` says `status=erase_waits_for_clock ... now=nothing` and exits 1
  (F-T-052-1921): behind, without counts; ahead, with the counts of the turn after `go-on --yes` below `after_go_on:`.
  Without the line row it says `reason=missing_line` and exits 1.
- Same snapshot, limit and rule on ids as `check`. It changes nothing.
- Tests only, from the second review of S6b2a1: six parts of `check` that no test held (F-T-052-2000), and the
  cut-connection test now finds its own connection alone, by a name of its own and the current database (F-T-052-2010).

**Older tests that changed, each approved by the orchestrator:**
- `f6d.test.ts`, test 750: **setup only**, no assertion and no expected value changed. The line was at `now`, which is
  "clock behind" under the new rule, so `dry-run` printed no counts. Now the line is 30 hours back (neither behind nor
  ahead), the pair ended 40 hours ago (was 10) and the message is 41 hours old, so that only the 48-hour guard excludes
  the pair. Taking that guard out of `dueForChatEraseSql` turns the test red (`due_chats=1` for `due_chats=0`).
- Two `dry-run` tests of `report.test.ts` (59 minutes, 30 days) expect the new answers, and the lines of an empty server
  have `held=0`.

---

## T-052 S6b2b: `ERASING=all` starts
Branch `agent/T-052-s6b2b-switch`, head `6397e1f3c43fa8886bd5aeda40cc26613b398029`. 149 added, 43 deleted lines after S6b2a2.

**This is the switch.** With `ERASING=all` the running server erases, for good, everything that is due. Nothing changes
for a server that says `off` or `chats`. The program does not check that anybody read the dry run first.

- `readConfig` no longer refuses `all`; the start code `erasing_all_not_built` is gone. Only the exact word `all`
  switches it on (F-T-052-1902).
- The README says what each mode erases, what stays (F-T-052-1903), that only this build or a newer one may run on a
  database once `all` has run, what set back to `chats` or `off` does, that nothing erases practice calls or attendance
  yet (keep practice off; F-T-052-1901), the container form of the operator command, and that a restore brings erased
  things back. Its four restore steps have not been tried, and it says so.
- F-T-052-1800: the loop looks for a stop before each of its questions, so `close()` waits for one of them at most.
- F-T-052-1801: tests for five rules of `erase_late` and `erase_waits_for_room` that no test held.
- F-T-052-1802: the test of the bare friendship row uses fixed ids on both sides.
- One row of `loop-all.test.ts` expects `erase_late` beside `erase_waits_for_room` for a live call held by a room
  (the change of F-T-052-1820; approved).

### Not in these slices
The app's deletion texts (`deletionTexts.ts`) and erasing of practice rows.
