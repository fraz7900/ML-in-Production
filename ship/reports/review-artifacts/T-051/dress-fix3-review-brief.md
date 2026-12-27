# Review, round 2: tests that look at the right moment (T-051, F-T-051-750 to 760): fresh Astra = S, fresh Opus = O. SMALL

You wrote none of it. Read `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

- Branch `agent/T-051-dress-fixes2`, on top of `faa74ed440f68e16ea6e5947b8979b98abc948d1` (pull request #218, passed). Round 1 judged `fcb7337f98e8c268fb970a8adc190ccf16e0f945`: Astra T-051.79 and Opus T-051.80, both FAIL. **Your delta: `git diff fcb7337f..<head>`.** `src/upgrade.test.ts`, four test files of `src/talk`, one sentence of the backend README. No product code. The merged pull request will contain `faa74ed4..<head>`, so say also whether anything in that whole is wrong that round 1 did not see.
- What it had to do: `dress-fix3-brief.md` beside this file, with its addition. Round 1: `dress-fix2-s/`, `dress-fix2-o/`. The red on GitHub: `tuple-ci/`. Builder's scripts and logs: `dress-fix3-build/`: claims, not evidence.

## What to answer

1. **The ids of round 1**: 750, 731, 740, 751, 752, 753, 755, 756, 757, 758: fixed or open, each at the head.
2. **`upgrade.test.ts`, helper `within`**: limits counted in turns of 10 ms. Can it be green although the server answered late on a machine that is not busy? Can it be red without a fault when the process stands still for 400 ms? Is every old limit there, and the time that a used connection must stay held after its answer?
3. **760, `src/talk`**: a parked request must now be seen waiting for exactly the expected kind. Did any case become weaker than at `fcb7337f` (a comparison gone that `park` does not make; "got through" no longer noticed in `routes.test.ts`; the case in `accept-beside.test.ts` where the yes gives up)? Can a case now wait longer than another limit it depends on?
4. **Faults of your own**, file cache off (`--no-fsModuleCache`), proven loaded, in memory. S: one product fault in `src/app.ts` that `upgrade.test.ts` ought to notice, not one of round 1. O: one product fault in `src/talk` or `src/db.ts` that changes what a request waits for (for example a lock taken in another order, or not at all), run against the talk files as they were at `fcb7337f` and as they are now.

A finding is BLOCKER or MAJOR only by the rubric, with a saved reproduction. Everything else is MINOR.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then `git rev-parse HEAD`. Only your own worktree; scratch `data/dressfix3-s/` (Astra) or `data/dressfix3-o/` (Opus), made in a command of its own before the first log goes there. Own database `yaarian_dressfix3s_test` (Astra) or `yaarian_dressfix3o_test` (Opus) on 127.0.0.1, dropped at the end by its full name; the containers are running, start or stop none; nothing against another database. Untracked files that you find are not yours. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no command text built from variables for a shell, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own, by process id. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts, few and larger.

The orchestrator runs `upgrade.test.ts` three times under load, `src/talk`, the README tests, the lock scan, typecheck and lint: do not repeat them as a whole.

Result in your scratch, format of `docs/review-protocol.md`: `t051.json` with the ids above and their status, new ids `F-T-051-761` to `764` (Astra) or `765` to `769` (Opus): severity, class, cause tag, reproduction, `decision` null. A short `REPLAY.md`. Then the verdict at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
