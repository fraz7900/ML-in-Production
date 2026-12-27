# F7d: the fixtures move back, two tests get sharper (T-052), tests only

**Start since 02:24 EST: `62ca80393860767afb280dc6f32636f7fe97068c`** (local in your worktree, not pushed yet): `ebaf8a83` below plus two merges of the
orchestrator that bring the branch onto the new `main` `964d5afd` (#212). The diff to `origin/main` is only the F7 files. Your one push at the
end carries these merges too; that is right.

Branch `agent/T-052-f7-independent`, start `ebaf8a8379ad046a6f879818a087c012a7f0b7dd`. The fresh Opus found no fault in the product and all six older findings closed, but says FAIL for one reason (`f7c-o/t052.json` beside this file, with `f7c-o/REPLAY.md`). No product code, no older test changes.

| Finding | What must be true afterwards |
|---|---|
| F-T-052-870 (MAJOR) | The fixtures and both cases 8 stand in `f7-story.test.ts` again; `test-f7-story.ts` and `f7-pairs.test.ts` are gone. The two guard tests `ended.test.ts` and `f6b-hold.test.ts`, which stay as they are, are green again: they read every `.ts` file that does not end in `.test.ts`. The file may have about 430 lines; that is allowed here. The text of the cases does not change while it moves. |
| F-T-052-871 | At least one ending of case 1 opens with a question that has a language, and one with an interest, so that a last update that forgets `opener_language` or `opener_interest` turns F7 red. |
| F-T-052-872 | Case 7 "a chat that cannot be erased" has a due chat on each side of the stuck one (for example 70, 60 and 50 hours), so that it proves its point whichever is taken first. |

(The move out was partly my own fault: I had asked for the name `test-…` because of the lock scan and had not thought of these two guards.)

**First step:** run `ended.test.ts` and `f6b-hold.test.ts` at the start and keep the red log. Deleting your two tracked files on your own branch is allowed (D-525): `git rm` with exactly the two paths.
**Faults,** one by one, module cache off (`--no-fsModuleCache`), proven loaded, restored in a `finally` block: r2 of `f7c-o/run-faults.mjs` (forgets language and interest), r3 and r4 (order turned round; a failing chat ends the round), and o1, x5-a, x5-b of `f7c-build/prove.mjs` once more after the move. Which of them must be red: all but r3 (an order alone breaks no promise). Table in `data/f7d/pr-body.md`; begin with the text of `f7c-build/pr-body.md`.
**Checks:** the WHOLE folder `src/safety/erase/` and `src/lock-sites.test.ts`, split so that each run stays within about a minute; the F7 files three times; typecheck; lint.

**Rules:** scratch `data/f7d/`; database `yaarian_f7_test`, dropped at the end; one worker. Commit with your trailer, push only your own branch by name, once. No install, fetch, container, pull request, push to `main` or force-push; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no subagents. A dcg block or a refused request: stop, report code and command (own tracked test files and own scratch may then be edited with the Edit tool: D-162, D-583). Skip `shipctl report`. Leave your scratch until I copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
