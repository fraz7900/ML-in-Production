# Delta review of F7c: the independent erasing tests after six small repairs (T-052), tests only

You wrote none of it. Round 1 was a fresh Opus at `b73733e8533d249c0caef0c2df633a5a543c33b6`: PASS with six MINOR findings F-T-052-860 to 865, all about the tests (`f7-o/t052.json` beside this file, with `f7-o/REPLAY.md`). You review the difference to the new head `ebaf8a8379ad046a6f879818a087c012a7f0b7dd` (branch `agent/T-052-f7-independent`, base of the whole slice `b7ad045f8461a63cf2d5a1bc76cc241a73854a31`): four test files in `projects/yaarian/services/backend/src/safety/erase/`: `f7-clock.test.ts`, `f7-pairs.test.ts` (new), `f7-story.test.ts`, `test-f7-story.ts` (new; the fixtures moved out of the story file). No product code. This is a correctness review of our own app's tests.

**Why it matters:** the erasing job stays off until these tests are green AND honest. A test that is green although the promise is broken is the worst fault you can find.

**What was asked:** `f7c-brief.md`. What the builder says, with its fault table: `f7c-build/pr-body.md`.

**Do**
1. Each of the six findings: closed, partly, or not? By reading AND by its own reproduction where there is one.
2. The move of the fixtures: compare old and new text. Did any case, expected answer or check get lost or weaker? Count the cases before and after.
3. Case 5 "erase" now tries again after `erase_failed` when the short limit of the fixture ran out. Can this hide a real failure of the product (a round that fails for its own reason, a chat that is never erased)? Is the end after three tries red?
4. Case 7, new: does the stuck chat really get stuck in the product's own way, and is the next chat really handled after it in the same round? Would the test notice if the order were turned round?
5. Case 8: does each writer that is counted as proof really write when the chat is open? The builder leaves out the friend-request action and says why: right?
6. Two or three faults of your own in the product, none of those already used (`f7-build/`, `f7b-build/`, `f7-o/faults.mjs`, `f7c-build/prove.mjs`), one by one, module cache off (`--no-fsModuleCache`), each proven loaded and restored in a `finally`.
7. The three test files and `src/lock-sites.test.ts` once green, typecheck, lint.
If the PRODUCT is wrong somewhere, say so: that is the best result.

**New ids:** `F-T-052-870` to `879`. Scratch `data/f7c-o/`; database `yaarian_f7co_test`. One result file `t052.json`: `verdict`, `summary`, `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null), as in `f5b-review-brief.md`; each of 860 to 865 with one line in the summary; a short `REPLAY.md`. Save as you go.

**Rules:** the folder already stands at the head; check it with `git rev-parse HEAD`. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; one worker. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. A dcg block or a refused request: stop, report code and command (own scratch edits with the Edit tool: D-583); do not run the same thing in another form. Leave your scratch until I have copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
