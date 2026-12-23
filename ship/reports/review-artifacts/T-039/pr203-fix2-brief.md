# #203, last narrow pass (D-269, D-393)

Folder `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus`, branch `agent/T-039-s4-3a-cleanup` at `be8a0e96`, new commits only. The second review found everything of the first round closed, and one new fault: `data/reviews/pr203-opus-r2.json` in the main checkout (801 MAJOR, 802, 803), scripts in `ship/reports/review-artifacts/T-039/pr203-opus-r2/`. An open MAJOR after this pass goes to the user.

1. **801 (MAJOR):** when the run itself fails **and** the clean-up fails, `withBackend` reports only the run's error; a database that stays or a child that lives on is named nowhere. My sentence "the run's failure first" was meant as an order, not as "only". Now: with a clean-up failure, throw an `AggregateError` whose message begins with the message of the run and then names every leftover (the database by name), with `errors` in the order run, stop, drop; without one, the run's error unchanged, the same object. Take over `run-and-drop-fail.ts` and `outage.ts` as tests, with doubles where a database is not needed.
2. **802:** `writeRunNote` checks a note with the same rules as the reader and throws before it writes, so that no note is ever written that cannot be read again.
3. **803:** tests for the seven protections that can be taken out unseen (list in the finding; for the rename: write through a link and look at the link's target).

Not here: 804 (limits for `adb` and LiveKit steps) and 728 belong to #204.

About 100 lines, most of them tests. The rules of `pr203-fix1-brief.md` hold: only databases that your test made, end no process that it did not start, no Docker, LiveKit or phone, at most 2 workers; each point broken once; typecheck, the `scripts` tsconfig, lint, `bash scripts/check.sh`, `e2e-smoke.ts` once. Push once; text in `data/pr203-body.md`, without results of reviews. Finish with the head, the diff stat against main, the breakages and the results.
