# Review of the last small repair (D-590): tests only. Fresh Astra = S, fresh Opus = O. VERY SMALL

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Delta, and only this:** `3087b4e93a3bc3dd8c1b4c24268e12b778279564` to the head named in the "go", branch `agent/T-051-dress-fixes2`: `src/upgrade.test.ts` and one line of `src/talk/accept-beside.test.ts` in `projects/yaarian/services/backend/`. No product code. The user approved this repair and a review of only this change (D-590).
- Brief: `dress-fix5-brief.md` beside this file. The round before: Astra FAIL (T-051.83, `dress-fix4-s/`), Opus PASS (T-051.84, `dress-fix4-o/`), results in `data/reviews/t051-dressfix4-{astra,opus}.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo/`; each folder has a `REPLAY.md`. The builder's evidence: `dress-fix5-build/` (claims, not evidence).
- The follow-up as a whole (`faa74ed440f68e16ea6e5947b8979b98abc948d1` to the head) goes into pull request #218. The versions of `upgrade.test.ts` to compare with: `faa74ed4`, `b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8`, `3087b4e9`.

## What must be true

1. **770:** both cases that use a connection a second time run at once AND after 300 ms. A server that refuses immediate use (150 ms of cleaning) is seen; so is a cut 500 ms after the first answer.
2. **771:** 600 ms of stand-still before the server accepts the connection leave "where the answer never goes out" green.
3. **775:** so do 600 ms that begin 0, 200 or 450 ms into the pause. A server that lets go too early (2.2 s instead of 3 s) is still red: the whole time from the acceptance is measured now, and the demand (2,500 ms) is the same as 500 ms of pause plus 2,000 ms before.
4. **776:** the yes in "three closings behind a yes" counts as parked only at key 777.
5. **The rule:** no fault that ANY of the three earlier versions saw is lost, and no stand-still that any of them survived turns the head red. Compare line by line which timing went, stayed or came.

Run the evidence of the round before once against the head, and one or two planted faults of your own; `--no-fsModuleCache`, each proven loaded, in memory or on temporary copies; no tracked file stays changed.

What the standard of a finding is: a stand-still at a still other moment, or a longer one, that was red in ALL earlier versions too is pre-existing and MINOR. A regression is only what an earlier version did better.

**Known, not to be reported again:** 763 (a limit counted in turns may last a little longer); the same file run twice at once on ONE database disturbs itself in "counts a deadlock made on purpose".

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/dressfix5-s/` (Astra) or `data/dressfix5-o/` (Opus), made in a command of its own before the first log goes there; old copies of test files belong there too, never under `src/`. Own database on 127.0.0.1, `yaarian_dressfix5s_test` or `yaarian_dressfix5o_test`, dropped at the end by its full name. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, container changes, commits, pushes or subagents; end only processes of your own. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs the whole `upgrade.test.ts` (three times), `src/talk`, the README tests, the lock scan, typecheck and lint: do not repeat them.

Result: `t051.json` in your scratch, in the format of `docs/review-protocol.md`, new ids `F-T-051-780` to `784` (Astra) or `785` to `789` (Opus), with the state of 770, 771, 775 and 776; all earlier ids are carried over from the round before (750, 731, 740, 751 to 753, 755 to 758, 760 to 762, 765 to 767 fixed; 763 open, known). Severity, class, cause tag, reproduction, `decision` null. Then ONE verdict for the follow-up at the head (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
