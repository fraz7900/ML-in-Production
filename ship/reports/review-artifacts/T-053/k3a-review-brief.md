# Review: T-053 K3a and K3a2 (what staff see of reports), fresh Opus, round 1, as CRITICAL

Yaarian is a friends-first calling app. One person reads the reports, in a terminal on the server; the command itself comes next. These two slices are the queries under it: the list of open reports, one report, and what is in force now. They are the only place where words, handles and relations of people come out of the database for another person's eyes. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian": privacy, reports), `docs/threat-model.md`; D-491, D-498, D-503, D-509 in `ship/decisions.md`; `ship/reports/review-artifacts/T-053/k3-brief.md` (K3a is what was asked); the store and decisions beneath (`staff/store.ts`, `decide.ts`), migrations 001, 025, 029, 035, 037, 038; the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t053-k3a-body.md` (claims to be checked).
**Decided while it was built:** "known" to the reader means either of the two people is or was a friend, or blocked either way, over all their accounts; opening such a report writes an ordinary line, saying no writes a `refused` line; the reader's own account is given by its id, and an id that names no account stops the command; a report about the reader is shown only as a number, with how long it is kept; a flood of one person about one other is one line that opens its most urgent, then oldest report.

**Your folder** is in my message; `npm run build:shared` in `projects/yaarian` after each switch. All server tests in a database of your own: `YAARIAN_TEST_DATABASE=yaarian_k3a_opus` (you drop it by its full name).

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| K3a list, in force now | 0a823f97..627afc35 (0a823f97 joins `e0d998a5`, `ff248933`, `98aa54ed`, all reviewed: plain merges?) | F-T-053-321 to 335 | `data/t053-k3a-opus-r1.json` |
| K3a2 one report | 627afc35..3e2a2b42 | F-T-053-336 to 350 | `data/t053-k3a2-opus-r1.json` |

**Look hardest at**
1. **What must never come out:** install hash, line id, sessions, push tokens, other messages or chats, other friends, blocks or requests with others, consent, quiet hours, account ids beyond what an act needs. The marker test says it covers every column: does it, also for columns that a later migration adds, numbers, times, booleans, error texts, timing of answers?
2. **The reader's own reports:** can the reader learn anything about a report about themselves (number by category, in "earlier reports", through the reporter's counts, a flood line, in force, the order of numbers, a report opened by its place in the list while the list changes, a second account of the reader, a closed one)?
3. **Are the numbers and words true?** Counts by category and by different people over all accounts of a line; reports by a line against a line; preserved, closed, reopened ones; "earlier" that means "other"; blocked by the reporter over all accounts; friends since when; a deleted, suspended, replaced person; a call that was never answered; evidence that is missing. A reader decides about a person by these.
4. **First the log, then the screen:** a COMMIT without an answer, a failing line, a broken connection, a slow one: is ever a text given out without its line? What does the caller get in doubt?
5. **Between list and report:** things change in between (closed by nobody else, but deleted by retention, a new report of the pair, the person deletes the account): is ever the wrong report opened?
6. **Load and locks:** 10,000 reports, a flood of 2,000 by one person, long lines; do the queries hold up anything of the running server? Indexes.
7. Text comes out raw here and is made safe at the screen (`framed`): is that said where the next builder sees it?
8. Do the tests hold it? Faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** `staff/**`, safety, retention, migrations, the lock scans, typecheck, lint of the changed files. No full run (clean: 2919). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; other agents run tests too.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`; every probe with a time limit. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-k3a-opus-r1/` at the ROOT of your folder, without links, tool output inside it; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if somebody read reports with it today. Only findings of T-053 in the files; `decision` stays null; status `open`, `fixed`, `deferred` or `regressed`. Write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify.
