# Review of the joined tree J5 (T-048, T-051, T-052, T-053, T-054, T-055): fresh Astra = S, fresh Opus = O

You wrote none of it. The exact head stands in your start message. **This is a review of the joining, not of the parts:** each part has a fresh Opus and a fresh Astra PASS at its own head:
| Part | Head |
|---|---|
| Server: cleaning, lock checker, practice groundwork, contract | `e13b55f1` |
| Erasing job F6f | `b5934c49` |
| Staff command K3p | `aff002ca` |
| App F5h | `c137fb0e` |
| main (P1, P2 as squash merges, D-544, D-505) | `5327c9ca` |

Read: `j5a-brief.md`, `j5b-brief.md`, `j5c-brief.md` (what must be true), PROJECT.md, `docs/lessons.md` Part D. The builder's reports are claims.

**Do**
1. **Nothing lost, nothing added.** For each merge commit: the difference to what git makes by itself (`git merge-tree`) is only what the briefs name. For each part: every file that differs from the part's own head is explained by another part. The step with `-s ours` (J5c step 2) dropped nothing: prove it yourself.
2. **The hand-made places:** `src/app.ts` (start and stop of both cleaning jobs, one failing close does not keep the other or the pool from closing, nothing starts after a stop was asked), `src/logging.ts` (every code that is sent is in the list; `performance.now()`), `README.md` (true for the joined tree; the words about erasing), `src/lock-sites.ts` (exactly one read-only shape of `account_erasures` is accepted: try to get a write past it; the two files added to the list only read). In J5c step 3 `PROJECT.md` clashed on two neighbouring lines; the orchestrator's decision: the Privacy line is main's (D-544), the Critical paths line is ours (with `talk`, as in `ship/critical_paths.txt`). Nothing else in that file may differ from main.
3. **What two parts do to each other,** which no part's review could see. At least:
   - staff decisions (ban, lift, suspend, empty bio, close, clear order) against a chat being erased and against the small cleaning: lock order, deadlines, what the staff person is told;
   - `ERASING` off, `chats`: the other jobs are the same; one maintenance pool for two jobs, the must-end loop and the sweeps: can one starve another;
   - a report kept as evidence while its chat is erased, read by the staff command;
   - replaced accounts (`line_id`), deleted accounts and the staff command;
   - the app against this server: the error codes and fields it reads all exist here; strict on the server, tolerant on the app (D-260); nothing in the app shows practice calls or calls that are switched off for the first test;
   - migrations in one order on an empty database and on a database that stands at main's last migration.
4. `src/j5a-together.test.ts`: would it notice if one job were missing, not closed, or silent? Two faults of your own (O: four) in the hand-made places, module cache off, each proven loaded.
5. Privacy and safety rules of PROJECT.md in the joined log lines: no id, handle, text or code.

Do not repeat the parts' own reviews or the whole suites (the orchestrator runs them). Measure any doubt against the part's own head: what was already so there is pre-existing, goes to the backlog and does not fail the gate. The backlog lists stand in `ship/decisions.md` and the result files in `data/reviews/`.
**New ids:** S `F-T-051-590` to `599`, scratch `data/j5-s/`, db `yaarian_j5s_test`. O `F-T-051-600` to `609`, scratch `data/j5-o/`, db `yaarian_j5o_test`. One result file per task, `t048.json`, `t051.json`, `t052.json`, `t053.json`, `t054.json`, `t055.json`, each with a `verdict` at the exact head (short where the joining does not touch the task); a finding stands in the file of the task it breaks; `decision` stays null; a short `REPLAY.md`. Save as you go.
Rubric, rules and result format: `../T-052/f5b-review-brief.md`.
**Rules:** own database on 127.0.0.1 dropped by its full name; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, commit or push; no subagents. A dcg block or a refused request: stop, report code and command (own scratch edits by the Edit tool: D-583).

## Added for O (Dec 27, 00:15)
The exact head is now `aec4efc54a5965f02ba2b3e020f7b72edcd57f39`: the joined tree `b7ad045f` plus one commit with two new test files (F7, the independent tests of the erasing job; brief `../T-052/f7-brief.md`, author's table `../T-052/f7-build/pr-body.md`). `b7ad045f` itself changes one older app test with the orchestrator's approval (`a7dFixes.test.ts`: an eighth place, accepted by its exact text).
6. For F7: only these two files differ from `b7ad045f`; do the ten cases say what the design (`../T-052/e6-design.md`, 3a) says, with fixed expected answers and states the product can really have? Two faults of your own against them, not among the author's ten.
