# S7 fix pass 2: finding, repair, fault, message

The red proofs ran, after the dcg block (below), as plain direct vitest commands. "New" is the repaired tests at the
pushed heads, "old" is the same fault with `S7_OLD=1`. Logs beside this file (`r-*.log`); `marks.log` shows the faults
were loaded.

| Finding | Repair | Fault (`faults.config.mjs`) | New | Message on new | Old |
| --- | --- | --- | --- | --- | --- |
| 2160 reset in COMMIT | S7a: no answer from the server is "cannot follow" | watch: reset during COMMIT | alarm | "cannot follow: a query's answer is lost" | no alarm |
| 2161 END (and 2145) | S7a: the watcher asks the server's status | end:model; watch | red | "forbidden: accounts.receive_calls" | green; END and comment commits missed |
| 2162 alias with `;` | S7a: statements counted from commandComplete | alias, batch:model; watch | alias green (correct), batch red | "cannot follow: several statements" | alias red (false alarm) |
| 2105 late v3 write | S7b: journal empty from first try to last answer | delay, overlap:model | red | "something new between two after their end: POST /v1/friend-requests" | overlap green; delay already red, blamed on POST friend-requests, plus one unhandled 500 |
| 2165 line goes back | S7b: journal, only erase_line, never earlier | goBack:model | red | "more than the line changed, or the line went back" | green |
| 2166 copies overwritten | S7b, S7c: a report only inserts; all copies compared at the end | report:model | red | "wrote outside reports" | green |
| 2163 no saved profile | S7e: suspended people save one, compared after 29 days | savedBar:cases | red | "forbidden: accounts.profile_erased_at" | green |
| 2167 `weekend_100` | S7d: a word is replaced only when it stands alone | bio, bioTail:worlds | red | bio: "day 1: the answers have content"; bioTail: "14 answers differ between the worlds" | green |
| 2164 hour 672 | S7e: story half an hour before and after | profileEarly, profileLate:cases | red | early: "forbidden: accounts.profile_erased_at" (4 tests); late: "still there" | late green; early already red (full-profile story) |
| 2140 | S7e story | laterClosed:cases | red | "erase_late: said, or not said" | |
| 2141 | S7e story | latestEnd:cases | red | "not emptied by hour 72" | |
| 2142 | S7e story | usedClosedDeclined:cases | red | "used was not raised: expected 'answered' to be 'no'" | |
| 2146 real receipt | S7e story, v2 and v3 | v2confirm, v3confirm:cases | red | "expected [200, ...] to deeply equal [404, []]" | |
| 2147 clean-up | S7b: both errors, first as cause; started v3 requests settled | watch: third trial | pass | "the clean-up failed too, after: Error: the first error \| Error: Called end on pool more than once" | |
| 2084, 2144 header | S7a: header names the tests for O7, O8, O11, O12, O13 | none (comment) | | | |
| 2143 whole hours | S7d: left, said where the hours are cut | none | | | |
| extra | S7a, S7b | chain, undone:model; rolledBack:model; watch: journal trial | chain, undone red; rolledBack green (correct); trial passes | chain: "forbidden: accounts.receive_calls"; undone: "something new between two after their end: PUT .../call-consent" | |

Watch trials, new (3/3 pass): plain "7"; END "7, 0"; comment before COMMIT "7"; COMMIT AND CHAIN "7, 7"; DO "cannot
follow"; alias "0"; savepoint and rolled back "0". Old: END and comment give nothing, CHAIN "7, 7, 7", DO "7".

`bioTail` is a fault I added (stored bio plus a ` weekend_100` / ` weekend_200` tail): the reviewer's `bio` fault is
caught by the content check before the word border matters.

`used` in 2163 is not compared, because design section 5 raises it for a suspended person when an accepted request of
theirs is erased at hour 384.

## One hour early and late (13 tests: 3 model, 10 stories)
- Early: 5 failed, 8 passed. "gone too early or must stay" (friend_requests, messages).
- Late: 1 failed, 12 passed. Only the story "empties the opener with the chat at hour 48 and takes a request at hour 384"
  sees it ("still there"); the model tests do not.

## Stayed green
- alias and rolledBack on the model file: correct jobs.
- profileOnly (pass 1 fault): a correct job.
- o:5 on the model file; red in the stories.

## Other runs
- typecheck at all five heads: 0. Lint at the top: 0.
- model 3/3 in 79 s, worlds 1/1 in 109 s, stories 10/10 in 45 s; seed 18004 3/3 in 69 s, seed 777 3/3 in 63 s.
- The stories are slower than 22 s: there are ten test cases now, not four.
- The journal found no write during any probe: no table is on a "written by right" list.
- Faults of repair pass 1, at the top (`pass1-faults.log`), with the harness of that pass: red as before for hidden,
  hash, expiry, split, temporary, room, endings, go, evidence, visible, ids, o:20, c:1, 2, 3, 4, 5, 6, 10, 18, 21, w:14, 15.

## The dcg blocks
Code **439576**, rule `heredoc.posix:inline-launcher-unverified`. The command, run from the worktree root (nothing of it
ran):

```
C=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t052-s7-fix2/faults.config.mjs; FAULTS=none:watch bash data/t052-s7-fix2/run.sh -c $C --silent=false --disableConsoleIntercept > data/t052-s7-fix2/watch-new.log 2>&1; S7_OLD=1 FAULTS=none:watch bash data/t052-s7-fix2/run.sh -c $C --silent=false --disableConsoleIntercept > data/t052-s7-fix2/watch-old.log 2>&1; cat data/t052-s7-fix2/watch-new.log data/t052-s7-fix2/watch-old.log
```

Code 585763, rule `heredoc.posix:process-substitution`, blocked a `python3 -I -c` edit script earlier; it did not run,
and the same edit was made with the Edit tool (D-162). Its form: `cd <worktree> && python3 -I -c '<read
test-s7-model.ts, replace watched(), the imports and the columns WHERE, write it>' && git diff --stat && git diff
--numstat 30e92209... -- <that file>`.

## Pull request texts, what changes
- Slice 1: "compares whole rows after every commit" stays; the watcher now learns a commit from the server's status and
  command tags, not from the SQL text. A DO or CALL, several statements in one query and a lost answer stop the test.
- Slice 2: the database keeps a journal of every write (`test-s7-journal.ts`); probe, report, block and go-on are judged
  from it, not from pictures before and after. A failing clean-up reports both errors.
- Slice 3: every report copy of the run is compared at the end.
- Slice 4 (worlds): an id is replaced only where it stands alone.
- Slice 5 (stories): ten cases; adds saved profiles under suspension, a lift after deletion, a second end, fresh
  receipts, a declined-only account and hour 672.
