# Very small delta review: srv5, the last two commits (T-051), tests only

You are a fresh reviewer and wrote none of this. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go.

- Head `d59220e1f367bd2d9e7d02ea3d7aaa302fb7f092` (branch `agent/T-051-srv5-scan`). Start of the delta `69288bf9b08b52171e3814ee2a37273ca238247b`: a fresh Opus and a fresh Astra gave it a PASS (evidence `srv5-o/`, `srv5-s/`). This head becomes the head of pull request #213 (`a047413e` until now, base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`).
- `932d17e1`: `services/backend/src/j5a-together.test.ts`, repair of F-T-051-685 (the clean-up of 602 and 610 swallowed a failing second `app.close()`; only 601 rejects by design).
- `d59220e1`: `services/backend/src/staff/clean-text.test.ts`, one older test changed with the orchestrator's approval. Before: 100,000 characters within 10 s; GitHub's slow machine took 13 s. Now: CPU time in step with the length, not with its square.
- Builder's text and tables: `srv5-build/pr-body.md`, part 3 and the 685 row; scripts in `srv5-build/`. All under `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/`.

## Questions

1. Only these two test files differ from `69288bf9`.
2. 685: does a failing or never-ending second close turn 601, 602 and 610 red, does 601's own rejection stay allowed, and is still no later clean-up skipped when this one fails? The known limits F-T-051-680, 686 and 687 were there before and are in the backlog: do not report them again.
3. The time test: does it still protect what the old one protected (`framed()` in `clean-text.ts` must not take the square of the length; see `WINDOW`)? Is the ratio right as written? Can it turn red without a fault on a slow machine with four busy workers (garbage collection, the compiler's own threads in `process.cpuUsage()`, a coarse clock)? Which real square could it miss, and would that matter for the texts that the staff command shows?
4. Did any other check of the two files become weaker?

## Run (from `projects/yaarian` in your own worktree, one worker, module cache off)

The two files once; the time test at least 20 times, half of them on one core that a few busy processes of your own share (print the ratio with a temporary copy or an in-memory change, never in the tracked file); one planted square of your own in `framed()`, and one planted failing close. Each proven loaded and taken out again. Typecheck and lint. The orchestrator runs the whole server suite and the end-to-end scripts: do not repeat them. Own database `yaarian_srv5bo_test` (Opus) or `yaarian_srv5bs_test` (Astra), dropped by its full name.

## Limits and result

First step after the "go": `git switch --detach d59220e1f367bd2d9e7d02ea3d7aaa302fb7f092`, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/srv5b-o/` (Opus) or `data/srv5b-s/` (Astra), made in a command of its own before the first log goes there. Untracked files that you find are not yours: leave them; if typecheck or lint complains about exactly those, say so and go on. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. A dcg block: stop and report code and command (own scratch edits with the Edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

`findings.json` in your scratch in the format of `docs/review-protocol.md`: ids `F-T-051-690` to `694` (Opus) or `695` to `699` (Astra), severity, class, cause tag, reproduction, `decision` null. Then the verdict for T-051 at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
