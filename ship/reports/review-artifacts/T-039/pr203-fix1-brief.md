# #203, fix pass 1: the clean-up helpers

You brought this branch up to date. Folder `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus`, branch `agent/T-039-s4-3a-cleanup` at `d7419d23`, new commits only. The first review (Opus) passed it with small points, the second (Astra) failed it for one: in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/pr203-astra-r1.json` (741 to 748), `data/reviews/pr203-opus-r1.json` (721 to 728), probes in `ship/reports/review-artifacts/T-039/pr203-opus-r1/` and `pr203-astra-r1/`.

1. **741 (MAJOR):** the test deletes one fixed folder that a second run at the same moment also uses. Each run makes its own folder (`mkdtempSync` under the git-ignored `data/`) and removes only that one. Look for the same pattern in your other new tests (S4.3c too) and tell me.
2. **721, 747: tests that hold what the text promises.** Take over the Opus probes: the right field of `/proc/<pid>/stat` with a name with brackets and spaces; a hook that throws after the child or the database exists; two calls of `runAll` at once give the same promise; the note gets 0600 also when it existed with 0644; and the other breakages of 721 that stayed green (list in the finding, script `mutants.mjs`).
3. **724, 742:** a step that is added while the clean-up runs is run too; one that is added after it has ended is refused with an error.
4. **725, 743:** each step has a time limit (a named constant, 15 s unless the step says otherwise); a step that takes longer is reported as left over with its command, and the next ones run. Say in a comment that the step itself may still be going on.
5. **723, 744, 745:** the note is written to a new file with 0600 in the same folder and then renamed onto the old one; reading checks the type of every field; "no note" and "a note that cannot be read" are two different answers, so that the next command can say so.
6. **722:** dropping a database that does not exist is no failure (`DROP DATABASE IF EXISTS`, after the check of the name).
7. **727, 748** (older, in `e2e-backend.ts`): losing the admin connection during a run must not end the process without clean-up (a listener for its `error`); if stopping the child fails, the database is still dropped, and both failures are reported. The default values and the order of steps for today's users stay exactly as they are.

**Not here:** 726 and 746 (what the text filter lets through) come before S4.4; 728 belongs to #204.

**Rules:** tests first; each point broken once on purpose; no existing test gets weaker. About 200 lines; clearly more: tell me first. On the shared Postgres only databases that your test made itself; end no process that your test did not start. No Docker, LiveKit, phone. At most 2 workers; typecheck, `npx tsc -p scripts/tsconfig.json --noEmit`, lint, `bash scripts/check.sh`; one run of `e2e-smoke.ts`. Commands as in D-331. A blocked git command: report the code and WAIT. Push once, when all is green; new text in `data/pr203-body.md`, without results of reviews.

Finish with the head, the diff stat against main, which test was red with which breakage, and the results.
