# Review of the staff command stack, round 2, with K3k (T-053 and T-055, CRITICAL)

The staff command (`services/backend/src/staff/`): staff read a report, suspend, ban, lift, close, preserve, empty a bio, make invitation codes, and close an account whose phone was lost. The exact head stands in your start message. Read `PROJECT.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, then beside this file `k3k-brief.md` and `k3k-handover.md`; in `ship/decisions.md` D-498, D-502, D-549, D-552, D-560, D-562 (all in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only).

**Two parts, two result files, two verdicts:**
- **T-053**: base `bc1f3e43` to the head (find the full id with `git rev-parse`), the staff command.
- **T-055**: base `e1f56197` to the head, only the bio part: emptying a bio, and what the screens and the lines say about it.

**What is new since the last round:** `2d69468e1d1dd6972adc231274f542b9ff562692..HEAD` (K3k). Findings of the last round: `data/reviews/t053-k3stack-s.json`, `t055-b2-stack-s.json`; probes `ship/reports/review-artifacts/{T-053,T-055}/k3stack-s/` (`REPLAY.md`) and drafts of an unfinished Opus review `T-053/k3stack-o/`.

**Questions**
1. Every row of `k3k-brief.md` (690 = 678, 691 = 710, 692 to 696, 711, 714, 712/465, 320 = 331, 330, 332, 713, 715): fixed or not, by your own run of the old probe, in a table.
2. The one change inside a transaction (`codes.ts`, `makeInvitation`: "is the command still there?" right before the COMMIT, and the account shown must be the one linked). Is a code ever stored for a command that was left, or for another account? What happens when the answer of the COMMIT is lost?
3. Is there any order of steps, lost answers, second readers, Ctrl-C, Ctrl-Z, a resize or a closed terminal after which a screen or the last line says something false about what was done, or a decision is taken that the staff member did not confirm on a readable screen?
4. Does anything appear that must not: another person's text or account id in a log line, the code a second time, the bio of a deleted account?
5. Do the new tests fail when the thing they name is broken? Plant at least ten faults of your own choice, not the builder's.

**Known, not to be reported again:** no paging by handle; `src/staff/**` is not yet in `ship/critical_paths.txt` (the user merges that); wording that you only like better.
**Rubric:** `docs/review-protocol.md`. A MAJOR needs a broken acceptance criterion or documented behaviour AND a saved reproduction. A new finding of class pre-existing or out-of-diff does not fail the gate; say the class.

**Rules.** Read-only on tracked files: change only copies in your scratch folder, or in memory. Your own test database, 127.0.0.1 only, dropped by its full name at the end; tmux only with a socket of your own. vitest file cache off for faults (`fsModuleCache: false`), each proven loaded by a mark in a file. One test run at a time, one worker. Plain commands: no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. Put several checks into one script and say in each request what it touches. A dcg block: stop, report code and command, find no other way. No fetch, install, container, push. No subagents. The orchestrator has run all of `src/staff`, the lock scan, typecheck and lint: do not repeat them as a whole. Commands: `k3h-brief.md`.
**Results:** JSON in the two files named in your start message: `{"summary","verdict","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision"}],"previous":[...]}`; the cause tag `[missing context]` or `[ordinary mistake]` first in `evidence`; "not verified" named. Save findings as you go, so that nothing is lost if your seat ends early. Leave your scratch until I have copied it.
**Answer:** both verdicts first, then the table of old points, then the new findings.
