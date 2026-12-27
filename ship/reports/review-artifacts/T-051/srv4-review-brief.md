# Review of srv4: five small repairs in the server (T-051): fresh Opus = O, fresh Astra = S

You wrote none of it. Base `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` (the joined tree, pull request #212, both reviews PASS), head `118a42a4193a3aeaa2e86473b58448aff9ef91bf` (branch `agent/T-051-srv4-small`: `c8be56c6` = red tests, `118a42a4` = repairs). Five files, 175 lines added, 32 removed, all in `projects/yaarian/services/backend/src/`: `app.ts` (one line), `lock-sites.ts`, and three test files. This is a correctness review of our own server and its tests.

**What must be true** (the builder's brief is `srv4-brief.md` beside this file; its table of planted faults is `srv4-build/pr-body.md`):

| Finding | Promise |
|---|---|
| F-T-051-591, `app.ts` `onReady` | When the server was told to close while `redis.ping()` had no answer yet, a late answer starts no interval, sweep or loop. A normal start still starts everything, and a close still ends everything that was started. |
| F-T-051-590 = 604, `lock-sites.ts` | `safety/erase/ended.ts`, `safety/erase/main.ts` and `staff/read.ts` may only read `account_erasures`: an INSERT there is refused. The files that insert today keep that right. |
| F-T-051-570 = 580, `lock-sites.ts` | No statement refused at the base is allowed at the head. A hit found only because SQL comments were read as SQL says so in a note. |
| F-T-051-571 and 582, `index-shutdown.test.ts` | Each set-up step has its own limit of 5 s and ends with the child's output; an error of `child.kill` does not skip closing the proxy; the errors keep their order. |

F-T-051-581 is left out on purpose (backlog), as are 600 to 603.

**Do**
1. Read the whole difference. No older expected answer changed or weakened?
2. `app.ts`: is `closing` the right word there (not `closeRequested`)? Which starts stand before the check, which after? Does skipping the rest leave anything unset that the close then needs?
3. `lock-sites.ts`: the scan was rearranged. Compare base and head on the real source tree AND on your own list of forms (each rule, each kind of file, with and without SQL comments): anything refused before and allowed now? Any duplicate or lost message? Who prints `note`, and does an author really see it?
4. The shutdown test: is a limit of 5 s safe on a busy machine (GitHub's runner has few cores)? Can a set-up step that lost the race throw later without a listener? Does any child process, proxy or folder stay behind after each of the new cases?
5. Two or three faults of your own, NOT the builder's five, one by one, module cache off (`--no-fsModuleCache`), each proven loaded and restored in a `finally`.
6. The touched test files once green, typecheck, lint. NOT the whole suite: the orchestrator runs that.

**New ids:** `F-T-051-610` to `619` for O, `620` to `629` for S. Scratch `data/srv4-o/` or `data/srv4-s/`; database `yaarian_srv4o_test` or `yaarian_srv4s_test`. One result file `t051.json`: `verdict`, `summary`, `findings` (id, severity, class, status, file, line, title, evidence with the cause tag, test, `decision` null), as in `T-052/f5b-review-brief.md`; and a short `REPLAY.md`. Save as you go.

**Rules:** detach your folder at the head with `git switch --detach 118a42a4193a3aeaa2e86473b58448aff9ef91bf` after my go. Own database on 127.0.0.1, dropped by you by its full name; end no connection or process of others; one worker. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. S only: asking for escalated permission is the normal way out of your sandbox. A dcg block or a refused request: stop, report code and command (own scratch edits with the Edit tool: D-583). Leave your scratch until I have copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
