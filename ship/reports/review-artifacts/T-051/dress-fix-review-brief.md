# Review of the repairs after the dress rehearsal (T-051, F-T-051-701 to 707): fresh Astra = S, fresh Opus = O. SMALL

You wrote none of it. Read `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

- Branch `agent/T-051-dress-fixes`, base `main` `2657a48ed68b3435ad5866e65c234d55a1ecb6da`. The diff: one condition in `services/backend/src/friends.ts`, a new test file, and `services/backend/README.md`. Nothing else may have changed.
- What it had to do: `dress-fix-brief.md` beside this file. Where it comes from: `dress-s/t051.json` and `dress-s/REPLAY.md`. Builder's logs and fault table: `dress-fix-build/`: claims, not evidence.
- Three README lines (`ERASING=chats` in the sample, the sentence on `ERASING=chats`, `erase_failed`) passed an Astra review at c8700cfa. O reads them for the first time.

## Decided by the orchestrator, not to be reported

- The answer is 400 `invalid_request`, at the place of the other questions that a sender cannot ask: after the 404, before the 409.
- An old voice question that already waits when an operator switches calls off keeps its text. It cannot exist in a new database.
- The app is not changed: its picker hides the question while calls are off.

## What to answer

1. **The server line.** Is there still a way to a `voice_later` request with calls off (both checks of `checkCreate`, a race with a restart, another route that creates a request)? Does the order of the answers tell a sender anything new about the other person? Is anything different with calls on?
2. **The tests.** Would they notice the condition left out, turned round, or placed before the 404 or after the 409? One planted fault of your own (O: two), file cache off (`--no-fsModuleCache`), proven loaded, in memory or on a temporary copy.
3. **The README.** Is every changed sentence true? S: check each against the code. O: follow the new numbered order under "For the first outside test" word for word as far as `/readyz`, `erase check` and the staff command's first page, on your own new empty database, as somebody who knows nothing else; whatever you had to guess is a finding.

A finding is BLOCKER or MAJOR only by the rubric, with a saved reproduction. Everything else is MINOR.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then `git rev-parse HEAD`. Only your own worktree; scratch `data/dressfix-s/` (Astra) or `data/dressfix-o/` (Opus), made in a command of its own before the first log goes there. Own databases on 127.0.0.1: `yaarian_dressfixs_test` (Astra); `yaarian_dressfixo_test` and `yaarian_dressfixo_run` (Opus); dropped at the end by their full names. O for the running server: Redis `redis://127.0.0.1:6379/10` (check that it is empty; clear only your own keys by name, never a FLUSH), ports above 20000. The containers are running, start or stop none. Untracked files that you find are not yours. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own, by process id. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts, few and larger.

The orchestrator runs the friends, staff and erasing tests, the lock scan, typecheck, lint and the end-to-end scripts: do not repeat them.

Result in your scratch, format of `docs/review-protocol.md`: `t051.json` with the seven ids and their new status, new ids `F-T-051-731` to `739` (Astra) or `740` to `749` (Opus): severity, class, cause tag, reproduction, `decision` null. A short `REPLAY.md`. Then the verdict at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
