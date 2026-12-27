# F10: a report's words must not outlive the sign-out, and three missing tests (T-048 846, 847; T-054 237). VERY SMALL

Read `PROJECT.md`, `docs/project-map.md`, Part C and D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop until the orchestrator says go.

New branch `agent/T-048-f10-after-sign-out` from `origin/main` `2657a48ed68b3435ad5866e65c234d55a1ecb6da`, in your own worktree (`git switch -c`). Only `projects/yaarian/apps/mobile/src/`: one product line, and tests. No shared contract, no backend, no package.

## The work

1. **F-T-048-846 (MINOR, pre-existing), `viewmodel/safetyOutbox.ts`, `sendAgain`.** Send a report, 30 s without an answer, leave, "Try again", sign out, then the retry gets 500, 400 or no answer: `sendAgain` goes on after `close()` and writes the old marks back into `written` and `refused`, under a key that holds the report's words. Nothing shows it, but the words of one account stay in memory after its sign-out. First the test, red: after the sign-out and the late answer, nothing of the report is in the closed outbox, for the three answers. Then the repair; the reviewer's advice, tried in memory: `if (this.closed) return;` after `this.settled(since)`. Look also at the way of a `block` through the same function, and at a late SUCCESS after the close; if either leaves something behind, the same test and the same line cover it. If you find a third way back into the closed outbox, say so and stop.
2. **F-T-048-847, tests only.** The code is right, but two faults against the written rule for the empty entry stay green. Take over N3 and N6 from the Opus reviewer's `T-048/f8b-o/order.test.ts` in the style of `f8bReportWords.test.ts`. Prove: `p1_clearWhateverIsInherited` turns N6 red, `p1_guardAlsoScoped` turns N3 red (`T-048/f8b-o/faults.js`).
3. **F-T-054-237, test only.** The line that answers the person's own refused hello stays when a list shows a friendship and a later one shows its end. Take over P2 from `T-048/f8b-o/prof.test.ts` into `f9ProfileLines.test.ts`, with an assertion after the last list. Prove: fault `p2_refusedBecomesFriendship` turns it red.

The evidence folders are under `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/` (read only). Existing tests are not changed.

## Proof and checks

Red before green for 1, for the right reason. Every planted fault in memory (`--no-cache`), proven loaded by a mark, one table. Then the whole mobile suite once (`npm test -w @yaarian/mobile`, at most two workers), typecheck and lint, parts side by side.

## Limits

Scratch `data/f10/` in your worktree, made in a command of its own. No database or container is needed. No `npx`, `sed -i`, `perl`, heredoc, `rm`, `mv`, no variable in a redirect, no command text built from variables for a shell, no `git checkout` of files, installs, pull request, push to main, force-push or subagents; end only processes of your own, by process id. Untracked files that you find (`services/backend/.vitest/`) are not yours. A dcg block: stop and report code and command (edits of your own files with the edit tool: D-162, D-583). Asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts, few and larger.

Two commits (the repair with its test; the other tests), trailer `Co-Authored-By: Codex <noreply@openai.com>`, push your branch by name, no pull request. Report the full head, the table, the counts, what was not run. A short text for the pull request in `data/f10/pr-text.md`. Leave the scratch until the orchestrator has copied it; skip `shipctl report`.
