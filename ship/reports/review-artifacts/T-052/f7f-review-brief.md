# Short delta review of F7f: a retry must not throw away an answer, and two gaps (T-052), tests only

You wrote none of it. At `f83d26758142630397f90f84ed219a2e63260e02` a fresh Opus gave a PASS and a fresh Astra a FAIL with F-T-052-850 (MAJOR), 851 and 852 (MINOR): `f7-s/t052.json`, `f7-s/REPLAY.md`, `f7-s/coverage.md`. No fault in the product was found. You review only the repair. This is a correctness review of our own app's tests.

**Head to review:** named in the first message, branch `agent/T-052-f7-independent`; start of the delta `f83d2675`. Only `f7-story.test.ts` and `f7-clock.test.ts` in `projects/yaarian/services/backend/src/safety/erase/` may differ. The whole slice against `main` `964d5afd8f69f2d0c2f48efc17614e93af018846` is these two new files.

**What was asked:** `f7f-brief.md`. What the builder says: `f7f-build/pr-body.md` (claims, not proof). All these files stand beside this one in the main checkout; read them there, write nothing there.

**Do**
1. 850, case 5: can any attempt still end with `return false` before every answer that was given and the stored rows were checked? Go through both orders line by line, also when the 250 ms ran out early, in the middle or late. Can one of the new checks turn red without a fault, for example because the round goes on after the limit while the test still reads "intact"?
2. The same pattern in case 4 ("before", "during", "after").
3. 851: is the open chat really checked (status, two messages, ids, texts, order) at every place that later uses it as the expected answer (cases 1, 2, 9)?
4. 852: does the second old call go from L to D, is it really ended before the chat ends, and does a limit taken from the caller turn case 1 red?
5. The time of the stored copy at 47 hours: is it compared with the right message's own time, in the right order of rows?
6. No older expectation became weaker.
7. Replay `lost.raw`, `truncated` and `caller` (`f7-s/replay.mjs`), and one fault of your own about case 5. One by one, module cache off (`--no-fsModuleCache`), each proven loaded, restored in a `finally` with a byte check.
8. The two files once green, typecheck, lint. The orchestrator runs the whole erase folder and the lock scan at this head: do not repeat it.

**New ids:** Opus `F-T-052-874` to `879`; Astra `F-T-052-853` to `859`. Scratch and database: Opus `data/f7f-o/`, `yaarian_f7fo_test`; Astra `data/f7f-s/`, `yaarian_f7fs_test`. Make the scratch folder in a command of its own before the first log goes there. One result file `t052.json`: `head`, `base`, `verdict`, `summary`, `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null), as in `f5b-review-brief.md`; 850, 851 and 852 with one line each in the summary; a short `REPLAY.md`.

**Rules:** first step after the "go": `git switch --detach <head>`, then check `git rev-parse HEAD`. In `t-033-200-review-astra` two old untracked files (`a7c-check.tmp`, `EraseFailedScreen.tsx`) are not yours: leave them; if typecheck or lint complains about exactly those two, say so and go on. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; one worker. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. For Codex: asking for escalated permission is the normal way out of your sandbox. A dcg block or a refused request: stop, report code and command (own scratch edits with the Edit tool: D-583); do not run the same thing in another form. Leave your scratch until the orchestrator has copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
