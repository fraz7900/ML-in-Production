# F7: the independent test of the erasing job (T-052 E6), tests only, third author

You wrote none of F1 to F6 and did not review them. That is the point: the same story told by somebody who has read the promise and not the authors' tests. `ERASING=chats` may be switched on only when F2 and F7 are green. **No product code.** If a test shows that the product is wrong, that is your best result: leave the test red, save it, stop with it and tell me. Never bend a test to what the code does.

**The goal:** when two people are finished for good, their chat is gone for both 48 to 72 hours later, never earlier, never "never", and nothing that L (the living one) can see tells a block from a deletion.
**The larger feature:** deleting an account keeps its promise ("erased within 3 days").
**What depends on it:** the first outside test. No chat of a real person is erased before this is green.

**Read, in this order:** `PROJECT.md`; `docs/project-map.md`; `docs/lessons.md` Part C and D; `e6-design.md` beside this file, revision 3a: sections 1 to 4 and the F7 lines (search "F7"); the README of the backend, the part about erasing. Then the routes you call. Read the authors' tests in `src/safety/erase/*.test.ts` only for helpers, after your list of cases is written.

## How
- New files `src/safety/erase/f7-story.test.ts` and, if it passes 400 lines, `f7-clock.test.ts`. About 300 lines in all.
- Through the front door: accounts, friendships, messages, blocks, reports and deletions over the HTTP routes of the real app, and the real round of the job (the one the server's loop runs), not its inner functions. A lift, a suspension or a ban by the way the server has for it; where it has none yet, by one SQL statement in the test, named as such.
- Time: no waiting. Move the stored times back in your own test database, or give the job the clock its interface offers. Say in one line at the top which, and why that is honest. Never change the clock of the computer or of a container.
- The expected answers stand in the test as words from the design (status, body), not calculated by product functions.

## The cases (your list may be longer)
1. **Seven ends, one answer.** L blocks; D blocks; D deletes; staff close D; a new account on D's phone; D deletes while suspended; D is suspended and does nothing else. For each: L's answers to the chat, the friends list, a report of an old message and a report of an old call at 47, 49 and 73 hours. At 47 hours all alike, at 49 hours all alike, status and body. The chat's rows: there at 47; gone at 73 for the ends that are for good; for the bare suspension still there.
2. **Suspension lifted after four days:** the chat is back with every message, reporting with it. A second suspension starts 48 new hours. D deletes WHILE suspended: counts from the asking.
3. **L blocks D while D is suspended, and D is lifted soon after (476):** L's 48 hours count from the block; the chat does not come back; nothing erased returns.
4. **A block before, during and after the last update of the job (477):** it waits at most the budget, then goes through; the job never stands in its way.
5. **A report during a step:** stored WITH its text or refused, never stored without, never lost with a success answer. Both orders, from two connections.
6. **The clock:** back by 25 hours opens nothing again and erases nothing; ahead by 23 hours moves the line, ahead by 25 hours does not and says its word; `go-on --yes` moves it (478, both sides of the 24 hours).
7. **The job stood still for three days,** and comes back: everything due goes, nothing that is not due.
8. **Nothing new between two people after the end:** every route that can write between the pair (message, reaction to a request, call, consent, a poke) is refused or writes nothing, before and after the erasing.
9. **Living people lose nothing:** beside the ended pair, L has another friend and D had none; the other chat is the same to the byte after the round. Two servers' rounds at once: the same result.
10. **`ERASING=off`:** the line moves, nothing is erased, reports are refused as with it on.

## Proof
- For each case one planted fault in the product that turns it red (one by one, `fsModuleCache: false`, proven loaded by a mark in a file), taken back by you after each. A table in `data/f7/pr-body.md`. A case whose fault stays green is not finished.
- The two files three times in a row green; typecheck; lint. NOT the full run: I do that.

**Rules:** folder and head are in my message; branch `agent/T-052-f7-independent`. Own test database `yaarian_f7_test`, 127.0.0.1 only, dropped by you by its full name at the end; end no connection or process of others. One test run at a time, one worker; independent checks in one script, each within about a minute. Commit with your usual trailer, push only your own branch by name, at least every 30 minutes. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report code and command, find no other way. No install, fetch, container, pull request, push to `main`, force-push; no subagents. Older tests stay as they are. The repository is public: no personal, cost, tester or legal details.

**First answer, then stop (read-back, five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know. And your list of cases, one line each.
**At the end, in few lines:** the head, the cases with their faults, everything red with its reason, what was not run.
