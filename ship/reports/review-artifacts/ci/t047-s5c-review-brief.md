# T-047 S5c, and S3 to S5 as a whole: review

T-047 makes server tests that fail only on a busy computer steady, without making them blind. One false failure stops a merge; one blind test lets a real fault through; weigh both equally. An ordinary quality review of test code.

- **Head `3b388d4a`** (`agent/T-047-s5c-rest-of-budget`), checked out in your folder without a branch; packages installed. Your prompt says which object is yours; one result.
  - **c = `cbd719b5..3b388d4a`** (+37 -18, three test files). For Opus; S3, S4, S5 and S5b have their Opus PASS.
  - **Whole = `097613cf..3b388d4a`** (S3 `8fc93ab2`, S4 `b4519a2f`, S5 `154f1967`, S5b `cbd719b5`, S5c). For Astra: its last round found F-T-047-182 in S3; the user decided (D-457, 7a) that S3 to S5 are looked at together after the repair.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/ci/`: `t047-s5c-brief.md` (what was asked), `pr-t047-s5c-body.md` (what was done), `t047-s5-review-brief.md` (its section "Judge" for the whole, its rules for everybody), `pr-t047-s3-body.md`, `-s4-`, `-s5-body.md`; D-441, D-452, D-457; `data/reviews/t047-s3-astra-r2.json`, `t047-s5-opus-r1.json`; reproductions in `ship/reports/review-artifacts/T-047/`.

## Judge (c)
1. **182, 301, 302, 303: fixed?** Each with its status, with the reviewers' reproductions and a neighbour case (a second checkout in the same call, a slow first checkout and a fast second one, a retry inside the server).
2. **Can the new comparison fail on a right server?** The time that has "surely passed" comes from two readings of `Date.now()`, which are cut to whole milliseconds, while the server counts with its own clock and rounds its limit in its own way. Is there a pair of moments in which a right server's limit is one millisecond above what the test calls "left"? Show it by the sums or by many quick rounds, and name the smallest repair.
3. `recordingPool` must now be made anew for each server call: is that so everywhere it is used?
4. **303:** the round is repeated after a standstill of more than 0.5 s: can a wrong server hide behind it three times?
5. Left open by the author: `consent-era` and `join-removal` can still say "this computer was too slow" for a server that never waits (301). Is the test red there all the same? Then it is a text matter for the backlog.

## Judge (whole), besides
6. The points of `t047-s5-review-brief.md`; every finding of the earlier Astra round (181 to 186) with its status.

- IDs from your prompt; "status": open, fixed, not-fixed, regressed; "decision" stays null; MAJOR needs a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. Single files, one worker, about a minute per run, `--fsModuleCache=false` for a deliberate fault; no load rounds, no full suite. Your files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others stay unread; your scratch stays until the orchestrator has copied it. No commit, push, fetch, install or container.
