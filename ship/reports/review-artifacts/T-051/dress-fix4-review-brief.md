# Review of the narrow pass (D-269, D-589): tests only. Fresh Astra = S, fresh Opus = O. VERY SMALL

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Delta:** `b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8` to the head named in the "go", branch `agent/T-051-dress-fixes2`. Four test files: `src/upgrade.test.ts` and `accept-beside`, `block-closing`, `routes` in `src/talk/` of `projects/yaarian/services/backend/`. No product code.
- Brief: `dress-fix4-brief.md` beside this file. Round 2: Astra FAIL (`dress-fix3-s/`), Opus PASS (`dress-fix3-o/`), results in `data/reviews/t051-dressfix3-{astra,opus}.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo/`. The builder's evidence: `dress-fix4-build/` (claims, not evidence).
- This whole follow-up (`faa74ed440f68e16ea6e5947b8979b98abc948d1` to the head) goes into pull request #218, whose check at GitHub was red twice by old tests that looked too early. Its aim: tests that are steady on a slow machine and still see every fault they saw before.

## What must be true

1. **761 = 766:** when the second request of a pair waits for the wrong lock, the red names the lock that was seen. The way out ("not run") is taken only by a closing that never came to a lock of this test, and only when the yes gave up with 503. Is a real "gave up" of a closing still handled as before, so that a busy database gives no false red?
2. **762:** a cut 500 ms after the first answer is seen again, for the ordinary refused request and for the WebSocket on a used connection.
3. **765:** "no answer at all" stays green when the process stands still for 600 ms, and still goes red when the server lets go too early.
4. **767:** the first request of a pair counts as parked only where the case needs it (key 777 or the row). The builder reports one of five reds left under the planted short wait: the strict list of held locks in `routes.test.ts` sees the lock that the fault itself leaves behind. True, and is it right to keep that assertion?
5. Nothing got blinder: every fault that `b07e5ae7` or `faa74ed4` caught is still caught, and no case can wait past its own time limit.

One or two planted faults of your own, `--no-fsModuleCache`, each proven loaded, in memory or on temporary copies; no tracked file stays changed. Measure each doubt against `b07e5ae7`.

**Known, not to be reported again:** 763 (a limit counted in turns may last a little longer). The same file run twice at the same time on ONE database can disturb itself in "counts a deadlock made on purpose" (fixed key): that is so at the base and does not happen at GitHub; give two runs two databases.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/dressfix4-s/` (Astra) or `data/dressfix4-o/` (Opus), made in a command of its own before the first log goes there; old copies of test files belong there too, never under `src/`. Own database on 127.0.0.1, `yaarian_dressfix4s_test` or `yaarian_dressfix4o_test`, dropped at the end by its full name. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, container changes, commits, pushes or subagents; end only processes of your own. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs the whole `upgrade.test.ts` (three times), `src/talk`, the README tests, the lock scan, typecheck and lint: do not repeat them.

Result: `t051.json` in your scratch, in the format of `docs/review-protocol.md`, new ids `F-T-051-770` to `774` (Astra) or `775` to `779` (Opus), with the state of 750, 731, 740, 751 to 753, 755 to 758, 760 to 763 and 765 to 767 (read the earlier results; run only what this delta touches, and say which you ran). Severity, class, cause tag, reproduction, `decision` null. Then ONE verdict for the whole follow-up at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
