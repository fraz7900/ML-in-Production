# Review of the small bundle (T-048, T-051). Round 1. Fresh Astra = S, fresh Opus = O. SMALL

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Delta:** `5a1fabf75b5d845ea9a1a1b6960d7d2ac83edb24` (main) to the head named in the "go", branch `agent/T-048-small-bundle`, three commits. Files: `apps/mobile/src/viewmodel/safetyOutbox.ts`, `apps/mobile/__tests__/safetyOutboxClose.test.ts`, `services/backend/src/upgrade.test.ts`, all under `projects/yaarian/`.
- **Brief of the builder:** `small-bundle-brief.md` beside this file. Its evidence: `small-bundle-build/` (claims, not evidence).
- **Findings it answers:** F-T-048-850 (= 855) and 851, in `data/reviews/t048-f10-{astra,opus}.json`; F-T-051-780 (= 785), in `data/reviews/t051-dressfix5-{astra,opus}.json`, all in the main checkout `/home/fraz79/projects/paseo-trial-repo/`. Reproductions: `T-048/f10-s/`, `T-048/f10-o/`, `T-051/dress-fix5-s/`, `T-051/dress-fix5-o/` under `ship/reports/review-artifacts/`.

## What must be true

1. **850:** after `close()`, `started()` returns 0 and keeps nothing, for a report and for a Block; `settled(0)` and `keep(…, 0)` on a closed box change nothing.
2. **851:** if a listener closes the box during the Block's or the report's notice in `retry()`, nothing is marked and nothing is sent. `close()` also sets `reportOnWay` back; the builder's brief did not name that. Say whether it is needed and whether it can do harm.
3. **An open box behaves as before:** Report, Block, "Try again", the thank-you, drafts, an answer that comes late, a suspension (`hold`). No older report, words or person may be lost, sent twice, or shown to another account.
4. **780:** in "lets go after the time limit where the answer never goes out" the time is taken at the server's `upgrade` event. A limit of 2.2 s is red also with 600 ms of stand-still between connection and request. A missing `upgrade` event is a clear red, not a hang.
5. **The rule from the rounds before:** no fault that an earlier version of this test saw (`faa74ed4`, `b07e5ae7`, `3087b4e9`, `2ab2f00a`) is lost, and no stand-still that one of them survived turns the head red.

Plant one or two faults of your own for each point; caches off (jest `--no-cache`, Vitest `--no-fsModuleCache`), each proven loaded, in memory or on temporary copies; no tracked file stays changed.

A regression is only what an earlier version did better. **Known, not to be reported again:** 763 (a limit counted in turns may last a little longer); the same file run twice at once on ONE database disturbs itself in "counts a deadlock made on purpose".

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/smallb-s/` (Astra) or `data/smallb-o/` (Opus), made in a command of its own before the first log goes there; old copies of test files belong there too, never under `src/` or `__tests__/`. Own database on 127.0.0.1, `yaarian_smallbs_test` or `yaarian_smallbo_test`, dropped at the end by its full name. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, container changes, commits, pushes or subagents; end only processes of your own. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs the whole app suite, the whole `upgrade.test.ts` (three times), typecheck and lint: do not repeat them.

Result: `t048.json` in your scratch, in the format of `docs/review-protocol.md`, new ids `F-T-048-860` to `869` (Astra) or `870` to `879` (Opus), with the state of 850, 851, 855 and F-T-051-780, 785. Severity, class, cause tag, reproduction, `decision` null. Then ONE verdict (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
