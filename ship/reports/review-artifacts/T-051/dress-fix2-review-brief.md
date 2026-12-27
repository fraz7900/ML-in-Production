# Review: a test that looked too early, and two README sentences (T-051, F-T-051-750, 731, 740): fresh Astra = S, fresh Opus = O. VERY SMALL

You wrote none of it. Read `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

- Branch `agent/T-051-dress-fixes2`, on top of `faa74ed440f68e16ea6e5947b8979b98abc948d1` (pull request #218, reviewed: not your subject). **The delta is `git diff faa74ed4..<head>`: `services/backend/src/upgrade.test.ts` and two paragraphs of `services/backend/README.md`.** No product code.
- What it had to do: `dress-fix2-brief.md` beside this file. How the fault was found: `race408/`. Builder's scripts and logs: `dress-fix2-build/`: claims, not evidence.

## What to answer

1. **`upgrade.test.ts`.** Did any case become weaker: a status no longer compared, a limit longer, a moment no longer checked at which something had to be true (a connection still held, a refusal at once)? Can `letGo` still answer before the server has seen every connection the case is about, also for a second connection on the same server, a client that is refused, or `WebSocket` clients? Can a case now wait for ever, or go red on a slow machine for a new reason?
2. **README.** Is every changed sentence true against `calls/routes.ts` and the order of the first start? Would the printed commands do what they say on a new PostgreSQL?
3. One planted product fault of your own (O: two) that this file ought to notice, file cache off (`--no-fsModuleCache`), proven loaded, in memory. O also: the same fault against the file as it was at faa74ed4, to see whether the change lost or won something.

A finding is BLOCKER or MAJOR only by the rubric, with a saved reproduction. Everything else is MINOR.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then `git rev-parse HEAD`. Only your own worktree; scratch `data/dressfix2-s/` (Astra) or `data/dressfix2-o/` (Opus), made in a command of its own before the first log goes there. Own database `yaarian_dressfix2s_test` (Astra) or `yaarian_dressfix2o_test` (Opus) on 127.0.0.1, dropped at the end by its full name; the containers are running, start or stop none; run nothing against another database, so the README's database commands are judged by reading. Untracked files that you find are not yours. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no command text built from variables for a shell, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own, by process id. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts, few and larger.

The orchestrator runs the whole file under load, the README tests, the lock scan, typecheck and lint: do not repeat them.

Result in your scratch, format of `docs/review-protocol.md`: `t051.json` with the three ids and their status, new ids `F-T-051-751` to `754` (Astra) or `755` to `759` (Opus): severity, class, cause tag, reproduction, `decision` null. A short `REPLAY.md`. Then the verdict at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
