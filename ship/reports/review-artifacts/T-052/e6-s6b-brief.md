# T-052 E6 part 2, slice S6b: the server does all erasing steps by itself

**Goal.** Until now each erasing step stands alone, called by nobody. S6b lets the loop that already erases chats do all of them in the right
order, says in the log when something hangs, and gives the operator the numbers to decide. It lands **last of all**: every other slice of
part 2 is in main before it. Two pull requests, stacked, each at most 400 added lines:
- **S6b1, the loop:** `createEraseLoop` learns the mode `all`. The setting `ERASING=all` is still refused at the start, so nobody can use it.
- **S6b2, the switch:** `ERASING=all` is accepted; the command `erase check | dry-run` covers everything; README and the operator's guide.

After S6b2 nothing changes on a server by itself either: it does what `ERASING` says, and a human sets `all` after reading the dry run.

**Base:** as my message says. Branches `agent/T-052-s6b1-loop`, `agent/T-052-s6b2-switch`.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Parts C and D; `e6-design.md` sections 4, 5,
6 and 8 whole; the notes on S5, T4 and S6 of 2026-12-28 in `ship/decisions.md`; `src/safety/erase/*.ts` with `loop.test.ts`, `f6*.test.ts`,
`f7-*.test.ts`; `src/config.ts`, `src/index.ts`, `src/app.ts` where the loop is made; `src/logging.ts` (`ERASE_LOG_WORDS`).

## S6b1: the loop
1. **Order in a minute, one step at a time, one shared time budget as today:** the line; chats; friend requests; then for ended pairs consents
   and calls; then profiles; then bare friendships; then the last stamp. The order within a pair and an account is given by what a step
   needs, and each step asks again itself; the loop decides only what to try next. Chats keep the first place: their promise is the shortest.
2. **Nobody starves.** Every kind of work has a queue of its own with a mark, as the chats have, and a fair share of the minute when several
   have work. A pair or account that fails, or that waits, goes to the end of its queue and never stops the others.
3. **What is still to do is asked of the rows** (the exported "work" pieces of SQL), never concluded from the word of a step
   (F-T-052-1320). In particular: `waits_for_room` can mean that one call of 50 was busy (F-T-052-1360, review of S5), and `try_again` of the
   request step about its oldest row must not block the younger ones: oldest first, but not only the oldest.
4. **Errors of one pair or account** (`55P03`, `57014`, `40P01`, any other) are caught there: the word `erase_failed`, next one. The same one
   failing again and again is not "done" and not "waits": after a day it is late (point 5) like everything else.
5. **Words,** each at most once a minute, without id or number: `erase_failed`, `erase_waits_for_clock`, `erase_late`, and the new
   `erase_waits_for_room` (a due call is held by open room work for more than an hour). `erase_late` in the mode `all`: a chat 60 hours after
   its end as today; a pair's consents or calls 60 hours after its end, unless only a room holds them; a friend request 60 hours after its
   expiry; an account without `erased_at` 24 hours before its day (30 days after the earlier of asked and closed).
6. The consent step gets `config.CONSENT_ERA`. In the modes `off` and `chats` the loop does exactly what it does today, statement for
   statement: the existing tests stay as they are.
7. **Cost:** the questions of an idle minute on a server with 50,000 friendships and 20,000 accounts, nothing due, together under 100 ms.
   `accounts_pending_erasure` does not find accounts that are barred and due by `asked_at`; measure, and say if an index is missing (no
   migration without my word).

## S6b2: the switch
1. `ERASING=all` starts. The start word `erasing_all_not_built` and its refusal go, with their tests turned to the new truth (list each line).
2. `erase check`: for every kind of work: due, late, waiting for a room, the oldest in hours; and accounts by day. Exit 1 if something is late.
   `erase dry-run`: how many rows of each kind `all` would erase now, changing nothing; it reads in one snapshot. Only counts, fixed words and
   times; never an id.
3. README and the operator's guide: what each mode does; that `all` is chosen by a human after the dry run; what each word asks for; that a
   later restore of a backup from before brings erased things back, and what to do then (`e6-restore-notes.md`); the sentence about a restore
   that moves receipt generations forward no longer holds for erased pairs. `deletionTexts.ts` of the app names only messages and bio as
   copies that stay with a report: say in the report what is missing there; do not change the app.

## Tests
- The whole way with a fake clock and real rows, `all` from the first minute: a block between two living people; an unfriending; a deletion; a
  suspension with a deletion; two deletions of friends. On each day the map's words are true, and what must stay is unchanged.
- One pair that always fails and one that waits for a room, in front of 200 healthy ones: all healthy ones are done in the time that the
  budget allows; the right word is logged, once a minute.
- A stop at any moment and two servers at once: the same end.
- Modes `off` and `chats`: none of the new steps is ever called.

**Faults, checks, work rules, read-back:** as in `e6-s6a-brief.md`, with scratch `data/t052-s6b/`, databases `yaarian_t052s6b_test` and
`yaarian_t052s6b_guard_test`, and faults of your own for each numbered point above. Plan the cut before you write: tell me in the read-back
what goes into which of the two, with your estimate of lines.

**From S6c:** one call of the call step can last about twice its limit (a second try with a batch of 1 after `57014`): the time budget of a minute counts with it.

**From the review of S6a (into S6b1 unless it says otherwise):**
- F-T-052-1520: the comment in `last-step.ts` about the consent era lock gets its second reason: the era raise takes no pair key, it is kept
  apart by its EXCLUSIVE lock on `friendships`; the notice job changes only `pair_notice`. So `friendships` must stay in `LOCKED_TABLES`.
- F-T-052-1541: `erased_at` is not before the time read just ahead of the step; a code that ended 24.5 hours ago gives `erased`.
- F-T-052-1540 (S6b2, README): after a restore or a big load run `ANALYZE` before the eraser is switched on; else the last count can run out of
  its second on a very large database.

**From the review of S6c:**
- One call of `eraseCallStep` ends after at most three attempts, measured 2.9 s (this replaces "twice" above); waits for a connection come on
  top (2.5 s each). Heavy pairs: one call per second, each step first loses a second with the batch of 50. The minute's budget must not let one
  such pair take the turn of the others.
- F-T-052-1602: a thrown error, above all "Query read timeout" without a code, does NOT mean that nothing was deleted: the COMMIT may have gone
  through. Ask the rows again; never count, log or decide from the error alone.
