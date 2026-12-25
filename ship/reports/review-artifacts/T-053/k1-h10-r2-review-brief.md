# Review: T-053 K1 fix pass (round 2) and T-051 H10 fix pass (after its PASS), fresh Opus, delta reviews, CRITICAL

Yaarian is a friends-first calling app. K1 gives reports a result and staff a log that nobody changes; round 1 failed it, because the log could say for good who was reported. H10 lets a new phone in only with an invitation code; it passed, and its four MINOR points are closed here: a used code is now deleted. You wrote none of it. Only the fix commits are judged.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-498 and D-502 in `ship/decisions.md`; `ship/reports/review-artifacts/T-053/k1-fix-brief.md`, `T-051/h10-fix-brief.md` part B; the findings `data/reviews/t053-k1-opus-r1.json`, `t051-h10-opus-r1.json`; probes of round 1 in `ship/reports/review-artifacts/T-053/k1-opus-r1/` and `T-051/h10-opus-r1/` (use them again); the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t053-k1-body.md` and `t-039-202-review-opus/data/pr-t051-h10-body.md` (claims to be checked).

**Your folder** is in my message; `npm run build:shared` in `projects/yaarian` after each switch.

| Slice | Diff | Old points | New ids | Result file |
|---|---|---|---|---|
| K1 | 987ee4a7..3fecd309 | F-T-053-206 to 215 | F-T-053-226 to 235 | `data/t053-k1-opus-r2.json` |
| H10 | 5e8378fe..ee828a18 (with the plain merge of 67f35029) | F-T-051-81 to 84 | F-T-051-112 to 120 | `data/t051-h10-opus-r2.json` |

**Look hardest at**
1. **K1, the log:** can any line, alone or together with others or with what the database keeps, still name a reported or a reporting person after the report has gone (besides the nearness in time that is known)? Number and time by the trigger: COPY, several rows in one statement, a session in replica mode, a sequence used up; gaps.
2. **K1, the functions:** the savepoint as the first statement: outside a transaction, inside a caller's own savepoint, after an earlier error; what a caller sees and can still do after a failure; can a decision be committed without its line, or a line without its decision? The fixed error: is anything of the row left in any property, cause, stack or log?
3. **K1:** the clock set back; ids of exactly the server's form (also those that older rows have?); the scan's new rules: does one refuse something ordinary?
4. **H10, the deleted code:** two phones and one code in every order, with the first one failing, dying or running out of its 5 s; the same registration twice at once; a restart inside; a lost reply. Can a code be gone without an account, or an account be there with the code left? A code that is withdrawn or runs out during the wait. Does anything still lead from a code to an account (statistics, logs, the order of rows)?
5. **H10:** migration 036 as changed: does anybody have the old form (test databases that stay)? Codes that nobody used stay for ever: a danger?
6. Do the tests hold it? A few faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** the slices' tests, `auth/**`, safety, retention, migrations, lock scans, typecheck, lint. No full run (clean: K1 2770, H10 2722). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; one other agent runs server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `rm`/`mv`. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-k1-opus-r2/` at the ROOT of your folder; leave it until I write that my copy is made (caches in `cache/`, copies of source in `copies/`). Databases and schemas that you make carry your own prefix and are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. A finding's id must belong to the task of its file. Write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
