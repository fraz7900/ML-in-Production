# Review: the staff command after its repairs (T-053 K3h, K3i with K3c2; T-055 b2 with K3j). CRITICAL

Fresh reviewer, no part in writing it. Read `PROJECT.md`, `docs/review-protocol.md`, `docs/project-map.md`, `docs/lessons.md` Part D, D-498, D-502, D-509, D-547, D-549, D-269 in `ship/decisions.md`. What the command is: our own staff read reports, suspend, ban, lift, empty a bio, make invitation codes and close the account of somebody who lost their phone. It must never say something about a decision that is not true, and never show what staff may not see.

The head is in my message (branch `agent/T-053-k3i-codes-repair`). Two results, one per task:

| Task | What | Range | Brief of the builder | Your ids (O Opus / S Astra) | Result |
|---|---|---|---|---|---|
| T-053 | K3h, the LAST pass of K3e/K3g | `c27bec2f..e1f56197` | `k3h-brief.md` | F-T-053-690 to 709 / 710 to 729 | `data/t053-k3stack-<who>.json` |
| T-053 | K3c2 (codes, lost phone) and its first repair K3i | `bc1f3e43..c27bec2f` and `be3a7e99..head` | `k3c-brief.md` part K3c2, `k3i-brief.md` | the same | the same file |
| T-055 | b2, staff see and empty a bio, and its first repair K3j | `e1f56197..be3a7e99` (and what K3i changed in it) | `k3j-brief.md` | F-T-055-320 to 329 / 330 to 339 | `data/t055-b2-stack-<who>.json` |

Briefs lie beside this file. Old results in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t053-k3e-*-r2.json`, `t053-k3g-*-r2.json`, `t053-k3c2-opus-r1.json`, `t055-b2-*-r1.json`; reproductions in `ship/reports/review-artifacts/T-053/{k3r2s,k3r2-opus,k3c2-opus}/`. Every old open point gets a line: fixed, open or regressed.

**Decided, not a finding:** a look-up by handle writes one `list` line without an account; the second look right before a closing writes none; `emptyBio()` answers "changed" for a deleted account, the screen names it as deleted; staff see the bio only with a report; a suspension ends only by hand. If you think one of them breaks a rule, name the rule.

**Look at this first**
1. **The old reproductions, unchanged, at this head.** Where a sentence differs from a builder's brief, the brief wins.
2. **Truth of the last decision (573, 676).** Every decision (preserve, suspend, ban, lift, close a report, empty a bio, close an account, make a code): done, refused, busy, not known, then a failed reading, Ctrl-C (the byte in raw mode, not a signal), Ctrl-Z and `fg`, SIGTERM, a closed terminal, at each step. Does any order say "not done" for something done, "done" for something not known, or keep the words of an EARLIER decision? Does a code exist that nobody saw without the screen saying it?
3. **What is decided is what was on the screen (571, 182, 677 onwards).** Two staff members at once; the report, the account, the bio, the handle changed between showing and typing; a newer account of the same phone; the same text again.
4. **What staff may see.** Nothing without its log line, in the same transaction; a deleted person's data only as the report kept it; a reader never about themselves; handles and bios only framed (control characters, very long, right to left, wide letters, 24 columns, narrower while asked).
5. **Lost phone.** Close and linked code: a barred person never gets round a bar; the owner deletes, returns, registers or is barred at the same moment; blocks go along; `INVITATION_REQUIRED` off; a second linked code; the living server hears the closing.
6. **Lists.** Total and rows from one statement, also empty; a report that arrives in between (556); one declined report does not hide later ones (623).
7. **The four parts together.** `menu.ts` and `decisions.ts` were changed by all: a rule that holds in one menu and not in the other, two ways for the same thing, a file past 800 lines.
8. **Tests that hold nothing.** Your own faults in the product lines of these ranges, ONE BY ONE, vitest's file cache off, each proven loaded; the builders' tables are claims (`data/pr-t053-k3h-body.md`, `-k3j-`, `-k3i-` in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/`).

**How it is judged:** K3h was the last narrow pass: a BLOCKER or MAJOR of the ranges that is still open goes to the user, so be exact about what a staff member would see and how likely it is. K3i and K3j are first repairs.

**Rules:** your folder is in my message; `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`; leave files that lie there. Own test database on 127.0.0.1: O `yaarian_k3so_test`, S `yaarian_k3ss_test`, dropped by you by its full name; no probe that ends connections or processes that are not yours. Real terminal: your own tmux socket with your letter in its name, ended by that name. `src/staff/**`, touched tests, lock scans, typecheck; NO full run, no container. One test run at a time, ONE worker; several checks in one script where you can. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/k3stack-<who>/` at the root of your folder, without links; leave it until I have copied it. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
Write each result file as soon as its task is judged. Form as in `data/reviews/`; `line` one number, `decision` null, status `open`, `fixed`, `regressed`. A BLOCKER or MAJOR needs a saved reproduction. No read-back: start, and finish with a verdict for each of the two tasks, old points and new findings in one line each, answers to the eight points, what you did not verify.
