# Review of J3i (T-051, D-562): the lock scan and the shutdown test, small delta

Range `7fae2485a0c1acac801ed3827c88445f75e53bdb..HEAD of agent/T-051-j3f-small-tests` (the exact head stands in your start message). Review only this. Read `PROJECT.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, the task brief `j3i-brief.md` beside this file, and the findings of the last round: `data/reviews/t051-j3h-{o,s}.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo`, with probes in `j3h-o/` and `j3h-s/` beside this file.

**Questions**
1. 560 = 550, 551, 561, 562 = 552, 563: each fixed, by your own run of the old reproductions (`j3h-s/scan.mjs`, `run.py`, `timing.py`; `j3h-o/run.mjs`), not by the builder's word.
2. Is there SQL that the first version (`27c2e354`, for `invitations`) or J3h saw and this head does not? And the other way round: does the second reading refuse SQL that somebody would reasonably write (a comment with a semicolon or a word like UPDATE in front of an allowed read)? Say what a person would see.
3. Does the running server change at all? It must not.
4. Can a test fail by chance now, or stay green when the thing it names is broken? The new clean-up of the shutdown test: is the first error the one that is reported, and does no process, folder or socket stay, whatever fails midway?

**Known, not to be reported again:** 553 (two clocks); a plain `INSERT` in `auth/small-clean.ts`; lock words inside a quoted value.
**Rubric:** `docs/review-protocol.md`. MAJOR needs a broken acceptance criterion or documented behaviour AND a saved reproduction. The scan is a guard for people who write code later: rate by what a person would really write.

**Rules.** Read-only on tracked files: change only copies in your scratch folder, or in memory. Your own test database, 127.0.0.1 only, dropped by its full name at the end. vitest file cache off for faults (`fsModuleCache: false`), each proven loaded by a mark in a file. One test run at a time, one worker. Plain commands: no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, find no other way. No fetch, install, container, push. No subagents. Commands of the checks: `j3h-brief.md`.
**Result:** JSON in the file named in your start message: `{"summary": ..., "verdict": "PASS"|"FAIL", "findings": [{"id","severity","class","status","file","line","title","evidence","test","decision"}], "previous": [...]}`; the cause tag `[missing context]` or `[ordinary mistake]` first in `evidence`; "not verified" named. Leave your scratch until I have copied it. Answer: verdict first, then the table of the old points, then new findings.
