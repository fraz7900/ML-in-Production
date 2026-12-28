Three pull requests, in this order. Base of the first: `agent/T-052-s6b1b-words` (`d86c7b89`).

---

## T-052 S6b2a1: `erase check` counts every kind of work
Branch `agent/T-052-s6b2a1-check`, head `b7d0d66ec7c6ad292fa78cd928a2508dcffe0c14`. 392 added, 86 deleted lines.

`ERASING=all` is still refused at the start. Nothing new is erased.

- `erase check` keeps its first line (the chats) and adds, for each kind of work, what is due, what is late, the calls a
  room has held for an hour or more, the oldest age in hours, the accounts by the day on which they are due to be
  finished, and `result=ok|late`.
- "Due" and "late" are the SQL pieces of the loop's own lists and log words, not a second copy.
- One read-only snapshot with a 60 s limit that ends in `erase_timed_out`. Counts, fixed words and times only, no id.
- Exit 1 if a chat or an account is late, an old sign-in hash remains or the line row is missing. With `ERASING=all`
  also if a friend request, a consent or a call is late.
- `erase dry-run` is unchanged here (the second half).

---

## T-052 S6b2a2: `erase dry-run` says what the mode `all` would erase
The second half, joined by the orchestrator. Its tree is that of `35ad0b47`. 185 added, 58 deleted lines after S6b2a1.

- `erase dry-run` answers for every kind what the next turn of the mode `all` would erase, counted to where that turn
  puts the line. `after_the_others` are rows and accounts that wait for an earlier step; whether each can then go is
  not asked. What becomes due later, and what the small clean removes, is not counted.
- Same snapshot, limit and rule on ids as `check`. It changes nothing.

---

## T-052 S6b2b: `ERASING=all` starts
Branch `agent/T-052-s6b2b-switch`, head `1571cb55ce501a1e9a987216e28dedeaa9b99e8a`. 142 added, 41 deleted lines after
`35ad0b47`.

**This is the switch.** With `ERASING=all` the running server erases, for good, everything that is due. Nothing changes
for a server that says `off` or `chats`. The program does not check that anybody read the dry run first.

- `readConfig` no longer refuses `all`; the start code `erasing_all_not_built` is gone.
- The README says what each mode erases, what stays, that only this build or a newer one may run on a database once
  `all` has run, that nothing erases practice rows yet (keep practice off), and that a restore brings erased things
  back. Its four restore steps have not been tried, and it says so.
- F-T-052-1800: the loop looks for a stop before each of its questions, so `close()` waits for one of them at most.
- F-T-052-1801: tests for five rules of `erase_late` and `erase_waits_for_room` that no test held.
- F-T-052-1802: the test of the bare friendship row uses fixed ids on both sides.

### Not in these slices
The app's deletion texts (`deletionTexts.ts`) and erasing of practice rows.
