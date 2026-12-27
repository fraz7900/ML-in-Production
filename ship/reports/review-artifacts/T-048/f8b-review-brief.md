# Review of F8b and F9 together, app only: fresh Astra = S, fresh Opus = O. A SMALL review

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Head:** `dbf1cbef99539490449b8861148be4484bffe643` (a merge of `df9cfd01`, F8b, and `031918e8`, F9) on branch `agent/T-048-f8-report-words`; base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. All files under `projects/yaarian/apps/mobile/`.
- **Part 1, T-048, round 2 (delta):** `315100869609db2542666a1fd5025c4fae72f6db` to the last commit before the merge. Brief `f8b-brief.md` beside this file; round 1: `data/reviews/t048-f8-astra.json` (FAIL) and `t048-f8-opus.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo/`, reproductions in `f8-s/` and `f8-o/`.
- **Part 2, T-054, round 1 (whole):** `964d5afd8f69f2d0c2f48efc17614e93af018846` to `031918e83f76e9ace10439eedff4b9bf8e3a4dfd` (`ProfileScreen.tsx`, `askedRequests.ts`, `f9ProfileLines.test.ts`). Brief `../T-054/f9-brief.md`.
- The merge itself: is the joined tree exactly the two parts, nothing lost and nothing added?
- The builders' texts, fault scripts and logs are claims, not evidence.

## Part 1: what must be true

1. **830 = 835, 831 = 836** are closed: run the round-1 reproductions yourself.
2. The rule in `f8b-brief.md` holds: a success clears equal words of the sending form by content; "Close" and the person's fallback go by identity only.
3. Words typed and not sent never disappear where they did not at the base. Words that were sent do not come back in the form that sent them after a real 204.
4. **837:** nothing is written into the outbox after sign-out by `failed()`. **838:** the three new tests turn red with their fault.

Decided, not to be reported: after "Close" without a 204, a draft that was changed (also only by a space) stays (R4a). Test 579 stays as it is.

## Part 2: what must be true

1. **220:** the neutral line that a friendship put there goes when a newer list shows the friendship ended. A line that answers the person's own refused tap stays.
2. **221:** the failure line of a hello gives way once a list shows the two are friends. Failure lines of a report or a Block are untouched.
3. **200:** an older read never undoes a newer confirmation; a newer read still does. The confirmation carries the number of the read that brought it.
4. Look hardest at two profiles of one person open at once, answers arriving in the other order, and every caller that confirms: does each pass the right number? `rememberAsked` has a default `readSeq = 0` used only by an older test: can a product path fall into it?

Two planted faults of your own for each part, jest's cache off (`--no-cache`), each proven loaded, on temporary copies or in memory; no tracked file stays changed. Measure each doubt against the base: what was already so there is pre-existing.

**Known, not to be reported again:** 752, 753 second half, 800, 801; an answer in time under a cover; a late thanks with words, or beside a failed line, claimed behind the Block confirmation.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/f8b-s/` (Astra) or `data/f8b-o/` (Opus), made in a command of its own before the first log goes there. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. At most four workers: the machine is short of memory. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator ran the whole app suite, typecheck and lint: do not repeat them.

Two files in your scratch, in the format of `docs/review-protocol.md`: `findings-t048.json`, ids `F-T-048-840` to `844` (Astra) or `845` to `849` (Opus); `findings-t054.json`, ids `F-T-054-230` to `234` (Astra) or `235` to `239` (Opus). Severity, class, cause tag, reproduction, `decision` null. Then TWO verdicts at the head, one for T-048 and one for T-054 (PASS or FAIL), the state of 830, 831, 835 to 838, what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
