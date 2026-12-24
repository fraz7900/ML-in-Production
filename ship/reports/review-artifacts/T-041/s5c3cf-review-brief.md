# T-041 S5c3c to S5c3f: small server points

Yaarian is a friends-first calling app. Practice calls are being built and are switched OFF. S5c3a and S5c3b have both reviews. On top lie four small slices with leftover points of earlier reviews. Your prompt says which object is yours; one result.

- **Whole = `5a9c83ef..f96cd1d4`** (c, d, e, f; about 450 lines, two thirds of them tests). For Astra.
- **Only f = `ce1edd91..f96cd1d4`** (107 lines: tests, the test-side lock scan, comments, documents). For Opus; c, d and e have their Opus PASS.
- CRITICAL area (`calls/**`, `rooms/**`). GitHub checks are stopped for a billing reason; not a finding.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-041/`: `pr-t041-s5c3c-body.md`, `-s5c3d-`, `-s5c3e-`, `-s5c3f-body.md` (what was done, point by point), `s5c3f-brief.md`, `t041-s5-design.md` sections 4 to 6; `data/reviews/t041-s5c3c-opus-r1.json`, `-s5c3d-`, `-s5c3e-`, `t041-s5c3a-astra-r1.json`, `pr206-opus-r2.json`, `pr206-astra-r2.json`, `group-p1-opus-r1.json`.

## Judge
1. **Each named point closed** (the tables in the texts), tried where it can be tried; each with its status.
2. **The few changes of behaviour (c and d), whole object only:** the closing pass of the attendance record skips a held row (`SKIP LOCKED`): is a row ever left open for good? The missed-call check now asks the delivery pool: right pool from every caller, no connection held while waiting for another? The 30-second loop starts no wait with an answer that misses somebody just let in: can it keep a call from ever ending, or end one with two people in it?
3. **The lock scan (f):** does it find everything that it found before (compare its result at both ends of the object, and at `3849048e`, with the reviewers' forms and some of your own), and is there no new false alarm in the real code?
4. **Tests that were changed:** has a protection been lost? The retry after a 503 (e), the narrowed rate-limit spy (f), the test that now watches the report deletion (f).
5. Are comments, README and documents true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Change no file in place; your own files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread; your scratch stays until the orchestrator has copied it. Single test files, one worker, `--fsModuleCache=false` for a deliberate fault; no full suite. Only the local test database with a schema of your own (`isolatedDatabase`), stand-ins for LiveKit; start, stop or change no container.
- The user may be testing with two phones on this computer (folder `t-039-201-review-opus`): never touch it.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
