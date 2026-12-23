# T-041 S4c (who was in a practice call, and for how long): second review at 554886fd

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `554886fd`, checked out; packages installed, shared code built. **Your object is `b006ea5a..554886fd`**, above all the new part `de34b581..554886fd`. b006ea5a is S4b (both reviews passed). CRITICAL area `rooms/**`. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-041/`: the design `t041-s4-rooms.md`, sections **3, 5, 7, 8 (S4c)**; the brief `s4c-brief.md`; the text `pr-s4c-body.md`; F-T-041-741 to 743 in `data/reviews/s4b-opus-r2.json`; D-292, D-299, D-302, **D-354** in `ship/decisions.md`; `docs/join-check.md`, `docs/threat-model.md`, `docs/review-protocol.md`; migration 026 (`call_attendance`) and its triggers.
- Settled after the brief: a leave that cannot be written is answered 204 with a fixed log code (D-354); a leave racing a hang-up may be some milliseconds after the call's end; the memory against double log lines holds at most 1,000 pairs and never leaves the process.

- **First review** (fresh Opus, FAIL): 901 MAJOR, 904, 905, 909, 910 MINOR: `data/reviews/s4c-opus-r1.json`, tests `s4c-opus-r1/`; brief of the pass `s4c-fix1-brief.md`. **Judge first:** is 901 closed for every kind of wait and slowness (lock, statement, a savepoint that fails, a COMMIT that waits), are the decision's own limits really back afterwards on both paths, and can a join with little time left still be lost because of the record (the author's first open point): if so, what is the smallest repair? Then 904, 905, 909, 910.

## Judge
1. **An allowed person is never thrown out because of the record:** a row that the table refuses, a time-out, a failing savepoint, a duplicate, a deadlock with another writer. And the other way round: no row without an allowed join.
2. **The leave:** closes exactly the row of that call, room and connection, once; duplicate, late, before its join, an old room, a second connection of the same person, a sweep's own event. It never removes anybody, never goes to the inbox, and holds up nothing behind it.
3. **The closing pass:** only rows of calls that ended more than 60 s ago; `unknown` never counts; what if the call's end is missing; cost with many rows; locks against a leave.
4. **741 to 743:** one log line for each refusal, whoever decides it, after the commit; what does the memory do wrong (restart, 1,000 pairs, two rooms, the same person again)?
5. **Friend calls:** no row, no line, no change except one UPDATE that matches nothing; is that UPDATE cheap (index), and can it wait for a lock?
6. **What the table now holds about a person** and that nothing deletes it: is the text complete and plain, so that the user can decide how long it is kept?
7. Do the tests fail when their line is taken out (samples)? Was an existing test weakened? Is the text true?

Known: the loop (S4d) is another branch and changes one line in `join-check.ts`; practice calls are off and every practice token is refused today, on purpose; nothing was tried against a real LiveKit.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. Repeat a time-out by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
