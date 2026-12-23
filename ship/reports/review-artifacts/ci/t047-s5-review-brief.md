# T-047 S5 and S5b: the rest of the tests that depend on a fast machine: first review

T-047 makes server tests that fail only on a busy computer steady, without making them blind. One false failure stops a merge; one blind test lets a real fault through; weigh both equally. An ordinary quality review of test code (and one optional parameter in `app.ts`).

- **Head `cbd719b5`** (`agent/T-047-s5b-short-waits`), checked out in your folder without a branch; packages installed. **One object, one result: `b4519a2f..cbd719b5`**: a merge of S3 (`8fc93ab2`) into S4 (two conflicts: look how they were solved), then S5 (`154f1967`) and S5b.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/ci/`: `t047-s5-brief.md` (what was asked), `pr-t047-s5-body.md` (the text for both, with the sums for "too late", the fault table and the ten rounds), `t047-s2-review-brief.md` (its rules hold for you), `pr-t047-s3-body.md`, `pr-t047-s4-body.md`; the findings F-T-047-183, 186, 201, 202, 221 to 225, 261 to 263 in `data/reviews/t047*.json`.

## Judge
1. **The new idea: a round whose look came late is repeated, not judged** (`judged-rounds.ts`). Can a wrong server ever get through as "late", three times or once? Does `never` hold everything that lateness cannot excuse, in each test? Are the limits for "too late" right (the sums beside them)?
2. **Each old fault turns its test red,** in time and with a late first round: a sample of your own, with `--fsModuleCache=false` (Vitest 5 keeps transformed code on disk even with `--no-cache`).
3. **Can the tests still fail wrongly?** Stand the test process, the child server and Postgres still for one or two seconds at the worst place, one at a time. The author names what is left: only Postgres or the child stands still.
4. `createAppPool` with an optional connect limit: default unchanged, and nobody but tests passes it?
5. The merge of S3 into S4: nothing of either was lost?
6. The three places of 186 in S5b, above all "nobody waits for the held row" instead of 1.5 s.
7. Is each named finding closed? Is the text true, with its corrections to S3 and S4?

Rules: IDs from your prompt; "status": open, fixed, not-fixed, regressed; "decision" stays null; MAJOR needs a saved reproduction. Single files, one worker; delays and faults only in copies under your scratch; no load rounds. The user may be testing with two phones on this computer (folder `t-039-201-review-opus`): never touch it. Commands: write tool for files, no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported with its code; nobody uses `dcg allow-once`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
