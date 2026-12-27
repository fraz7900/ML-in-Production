# Server slice srv4 (T-051): five small repairs in the lock scan, the start and one test

Base `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` (the joined tree, under its last review: that branch does not change through you). Branch `agent/T-051-srv4-small`. Under 200 changed lines. Nothing a user sees changes.

**The goal:** six known MINOR findings are closed, each with a test that is red before and green after.
**The larger feature:** the server of the first outside test; the lock scan is the guard that keeps later changes from writing to the wrong rows.

| Finding | What must be true afterwards |
|---|---|
| F-T-051-591, `app.ts` (`onReady`) | When the close began while `redis.ping()` had no answer yet, a late answer starts NO interval, sweep or loop at all. One check right behind the ping; look whether `closing` or `closeRequested` is the right one there and say why. A close during a normal start still ends everything that was started. |
| F-T-051-590, `lock-sites.ts` | `safety/erase/ended.ts` and `safety/erase/main.ts` may only read `account_erasures`: a plain INSERT there is refused, and the message names the file. `staff/read.ts` too, if it only reads today. The files that insert today keep that right. |
| F-T-051-570 = 580, `lock-sites.ts` | Both readings (with and without SQL comments) stay as they are: the safe side. When a hit comes ONLY from the reading that takes comment words for SQL, the message says so in one sentence: a note belongs in a `//` comment outside the SQL. One comment line at `mentionsTable` says the same. No statement refused today is allowed afterwards. |
| F-T-051-571, `index-shutdown.test.ts` | Every set-up step (fetch, opening the WebSocket) has a limit of its own, well below the test's limit, so that a hanging step ends with a clear message, the child's output and the clean-up. |
| F-T-051-582, the same file | A throw from `child.kill` does not skip closing the proxy; both errors are still reported, in order. |
| F-T-051-581, the same file | The "silent" case proves that a REPLY of the database to a running query was held back, not only that packets were. If that needs more than about 40 lines, leave it out and say so. |

Evidence of the findings: `data/reviews/t051-j3i-astra.json`, `t051-j3i-opus.json`, `t051-j5-astra.json` in the main checkout; scripts in `j3i-s/`, `j3i-o/`, `j5-s/` beside this file.

**Must not change:** older expected answers; the lists of allowed files except as above; `safety/erase/*`, `staff/*`, `packages/shared`, migrations, README.

**How:** first commit = the reproductions as red tests; second = the repair. Then for each row one planted fault (your repair taken out), one by one, module cache off (`fsModuleCache: false`), proven loaded, restored in a `finally` block; a table in `data/srv4/pr-body.md`. Checks: the touched test files, `lock-sites.test.ts` whole, typecheck, lint. NOT the whole suite: I do that.

**Rules:** own database `yaarian_srv4_test` on 127.0.0.1, dropped by you by its full name; end only processes that your own test started; one worker; each check within about a minute. Commit with your usual trailer; push only your own branch by name, once per finished step. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, push to `main`, force-push; no subagents. A dcg block or a refused request: stop, report code and command (own tracked source and test files, and own scratch, may then be edited with the Edit tool: D-162, D-583). Leave your scratch until I copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
