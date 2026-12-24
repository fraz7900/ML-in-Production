# T-041 S5c2 (fix pass 1) and S5c3c to S5c3f: one joint Astra review, two results

Yaarian is a friends-first calling app. Practice calls are being built and are switched OFF. Two small groups of server changes wait for their Astra look; your account has little left this week, so one reviewer takes both. An ordinary quality review.

- **Object 1 = `128515d0..ffc40030`** (about 140 lines, code only in `rooms/media.ts`): the repair of F-T-041-1361 and 1362 from the last Astra round. Brief: `s5c2-r2-review-brief.md`. New findings F-T-041-1661 to 1680. It is checked out in the folder `t-039-202-review-opus` (read only for you, packages installed): read it there or with `git show ffc40030:<path>`; to run its tests make a copy of the changed files in your own scratch.
- **Object 2 = `5a9c83ef..f96cd1d4`** (S5c3c, d, e, f; about 450 lines, two thirds tests), checked out in your folder. Brief: `s5c3cf-review-brief.md` ("Whole"). New findings F-T-041-1521 to 1540.
- Both briefs lie in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/` (read only); their sections "Judge" and "Rules" hold for you.
- **What matters most:** in object 1 that no request to LiveKit starts later than about 4 seconds after the row was taken, on every path; in object 2 the three changes of behaviour (held attendance rows are skipped, the missed-call check asks the delivery pool, the 30-second loop starts no wait with an answer that misses somebody just let in).
- Economical: one plain command per run, single files, one worker, no full suite (both ran green). Two result files, one for each object, each with its own verdict in the summary.
