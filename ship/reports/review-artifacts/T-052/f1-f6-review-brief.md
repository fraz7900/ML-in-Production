# Review: the first part of the erasing job (T-052 F1, F2, F3, F6), CRITICAL, fresh Opus = O, fresh Astra = S

You wrote none of it. When a chat between two people has ended for good, its messages are erased 48 to 72 hours later, for both; a report of an old message is possible for 48 hours after the end. **What must never happen: something is erased that somebody may still read or report; a chat that is open, or only paused by a suspension, is erased; a kept report loses its copy; the other person can tell a block from a deletion, a closing or a suspension.** Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only.

**Read:** `docs/review-protocol.md`, `docs/threat-model.md`; the design `ship/reports/review-artifacts/T-052/e6-design.md` (3a; sections 2, 3, 4, 6, 8, 9), `T-052/e6-f1-f4-brief.md`; `ship/decisions.md` D-001, D-491, D-498, D-523, D-544, D-546, D-548; `data/reviews/t052-e6-design-astra-r3.json` (points for the builders). The builder's texts (claims): `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-f1-body.md`, `-f2-`, `-f3-`, `-f6-`.

| Slice | Diff | Ids O / S | Result file |
|---|---|---|---|
| F1 ground, migration 042 | f7566a07..285034b3 | F-T-052-536 to 545 / 546 to 555 | `data/t052-f1-<who>-r1.json` |
| F2 reports by the line | 285034b3..720e0e64 | 556 to 562 / 563 to 569 | `data/t052-f2-<who>-r1.json` |
| F3 the chat step | 720e0e64..0d6fdba7 | 570 to 577 / 578 to 585 | `data/t052-f3-<who>-r1.json` |
| F6 loop, switch, commands | 0d6fdba7..1155aa46 | 586 to 597 / 598 to 609 | `data/t052-f6-<who>-r1.json` |

**Look hardest at**
1. **`ended` and "ended for good" in one place:** every way in which a friendship or an account ends or is barred in the code at this head (block, deletion, deletion while suspended, a new account on the same phone, a linked code, closing by staff, ban, suspension, its renewal, a lift, a lift that closes): right time, never too early, never emptied wrongly. Is there a second, older condition in the code that says something else (lists, chat, search)?
2. **The line:** two servers, restart, first start, clock back and ahead, exactly at the boundary, microseconds lost between the database and JavaScript, the row missing; a report at the moment in which the line moves or the step runs.
3. **The step:** only what is due; other pairs untouched to the byte; a message that is written, a block, an unblock-like act, a report, a deletion of the account, a staff decision at every moment; locks and their order against all other sites; a statement that runs into its budget; what a failed COMMIT leaves.
4. **What the other person sees** before and after, from every route that knows the pair: friends list, chat, search, report, call history, events, times of answers.
5. **The loop:** `off` really erases nothing and still moves the line; `chats` never starts by accident (config, default, test settings, image); starving, one bad pair, thousands due at once beside living requests; a stop in the middle; the words in the log (no id, number, name); the three commands as somebody in a hurry uses them.
6. **042 on a filled database:** time, locks, the statistics that keep samples (F-T-052-432) before and after ANALYZE and autovacuum, the dropped foreign key: what relied on it?
7. Tests that hold nothing: the red commit was left out for F6; faults of your own, each proven loaded.

**Rules:** your folder is in my message; `git switch --detach 1155aa46`, `npm run build:shared`. Own test database on 127.0.0.1: O `yaarian_f1f6o_test`, S `yaarian_f1f6s_test`, dropped by you by its full name; no probe that kills connections or processes of others. `src/safety/**`, `src/staff/**`, reports, close and delete, migrations, the touched tests, typecheck; of the lock scans `src/lock-sites.pstatic-s5d2.test.ts` and those that name `safety`; NO full run, no container. One test run at a time, ONE worker. Several checks in one script where you can.
Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/f1f6-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
Write each result file as soon as its slice is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`. A BLOCKER or MAJOR needs a saved reproduction. No read-back: start, and finish with a verdict for each slice, findings in one line each, answers to the seven points, what you did not verify.
