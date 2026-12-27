# Small delta review: srv4b, the rest of the small server slice (T-051, CRITICAL)

You are a fresh reviewer and wrote none of this. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of
`docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and
stop. The orchestrator says go.

- Branch `agent/T-051-srv4-small`. Base `118a42a4193a3aeaa2e86473b58448aff9ef91bf` (Opus PASS and Astra PASS there). Head
  `98d8d645d16f5a96a8be3174c958bcfcddb59010`: one commit, 6 files, +168 -8, tests, comments, one README sentence, one note text.
- **Head since 02:14 EST: `618fed9ab0ad93846bdf4f1fa241dd8f7e36f2c6`**: one more commit, one line in `src/staff/test-read-fixtures.ts`
  (F-T-051-670: random test handles that a registration refuses in 10 to 14 % of the cases). Review `118a42a4` to this head; the verdict names it.
- **FINAL HEAD, pull request #213: `a047413ee6df01e18464124d84fb4ae6797edd95`**, base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. On top of
  `618fed9a`: two merges of the orchestrator (the test repairs `495b8c44` of #212, then `main`, whose tree is the tree of `495b8c44`, with the
  `ours` strategy) and one commit that repairs F-T-051-650 and 640. For this head:
  - **Opus:** `618fed9a` has an Opus PASS (evidence `srv4b-o/`). Check that the merges change nothing by themselves (the difference to `main`
    is only this slice) and read the last commit; repeat of the older proofs is not needed. Ids `F-T-051-655` to `659`.
  - **Astra:** `118a42a4` has an Astra PASS (evidence `srv4-s/`). Read everything after it, also `618fed9a` and the last commit, and check the
    merges in the same way. Ids `F-T-051-660` to `669`.
  - The evidence of the builder for 640, 650 and 670 is at the end of `srv4b-build/pr-body.md`. GitHub runs the whole suites at this head.
- Task: `T-051/srv4b-brief.md`. Builder's table: `T-051/srv4b-build/pr-body.md`. Both under
  `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/`.

## Questions

1. Is it true that no behaviour of the server changes (`app.ts`: comments only; `lock-sites.ts`: the text of the note only)?
2. Are 601, 602, 603, 610 to 613 and 620 to 622 closed as the brief asks? One line each, with your own proof.
3. Do the new cases hold on a slow machine with few cores (GitHub's runner), and can one stay green although its fault is there? Look at:
   the 200 ms pause and the `_destroyed` reading in 610; one `setImmediate` before "nothing started" in 602 (is one turn enough for the late
   hook to go on, so that the case would really see a start?); the 5 s in 612; the 45 s limit in 571.
4. Can a case leave a child, a connection, a database or fake timers behind when it fails half-way?
5. Do the pool comment and the README sentence say what the code does (`safety/erase/`, `auth/small-clean.ts`)?

## Run (from `projects/yaarian` in your own worktree, one worker, module cache off)

The three touched test files, `lock-sites.test.ts` whole; the touched timing cases also under load (some busy processes of your own that you
end again). At least four planted faults of your own, one by one, proven loaded, taken out again. Typecheck and lint. The whole server suite is
run by the orchestrator: do not repeat it. Own database: `yaarian_srv4bo_test` (Opus) or `yaarian_srv4bs_test` (Astra), dropped by its full name.

## Limits and result

Only your own worktree; scratch in `data/srv4b-o/` or `data/srv4b-s/`, reproductions there. No `npx`, `sed -i`, heredoc, `rm`, `mv`,
`git checkout` of files, installs, containers, commits or pushes; end only processes of your own. Make the scratch folder in a command of its
own before the first log goes there. A dcg block: stop and report code and command. For Codex: asking for escalated permission is the normal
way out of your own sandbox.

`findings.json` in your scratch in the format of `docs/review-protocol.md`: ids `F-T-051-650` to `659` (Opus) or `660` to `669` (Astra),
severity, class, cause tag, reproduction, `decision` null. Then the verdict for T-051 at the head (PASS or FAIL), a table of what you ran, and
what you did not run. Leave the scratch until the orchestrator has copied it.
