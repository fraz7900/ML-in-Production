# Review of F10, app only: fresh Astra = S, fresh Opus = O. A VERY SMALL review

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the head.

- **Head:** `e183f3e386f80a2de384cab6e6b933c362fc74c9` on branch `agent/T-048-f10-after-sign-out`; base `main` `2657a48ed68b3435ad5866e65c234d55a1ecb6da`. One product line (`apps/mobile/src/viewmodel/safetyOutbox.ts`, `sendAgain`) and tests.
- Brief: `f10-brief.md` beside this file. The builder's evidence: `f10-build/` (claims, not evidence). The findings come from `f8b-o/` (846, 847) and T-054 (237).

## What must be true

1. **F-T-048-846:** after the sign-out (`close()`), no way through the outbox puts anything of a report or a block back into it: a retry under way with 500, 400, no answer, a success, a late success after the time ran out, and an answer for an equal report. Look for a way that the one line does not cover, also outside `sendAgain`.
2. The line takes nothing away before a sign-out: thanks, failure lines, "Try again" and the draft behave as at the base while the box is open.
3. The new test for 846 fails at the base for the right reason and would also notice a NEW map or set in the outbox that keeps the words.
4. **F-T-048-847** (N3, N6) and **F-T-054-237** (P2): each new test turns red with its fault (`p1_guardAlsoScoped`, `p1_clearWhateverIsInherited`, `p2_refusedBecomesFriendship`; `f8b-o/faults.js`) and is green without it. Existing cases are unchanged.

One or two planted faults of your own, jest's cache off (`--no-cache`), each proven loaded, on temporary copies or in memory; no tracked file stays changed. Measure each doubt against the base: what was already so there is pre-existing.

**Known, not to be reported again:** 752, 753 second half, 800, 801, 840, 845; T-054 230, 231, 235, 236; an answer in time under a cover; a late thanks with words, or beside a failed line, claimed behind the Block confirmation.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/f10-s/` (Astra) or `data/f10-o/` (Opus), made in a command of its own before the first log goes there. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox; put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs the whole app suite, typecheck and lint: do not repeat them.

Two files in your scratch, in the format of `docs/review-protocol.md`: `findings-t048.json`, ids `F-T-048-850` to `854` (Astra) or `855` to `859` (Opus), with the state of 846 and 847; `findings-t054.json`, ids `F-T-054-240` to `244` (Astra) or `245` to `249` (Opus), with the state of 237. Severity, class, cause tag, reproduction, `decision` null. Then TWO verdicts at the head, one for T-048 and one for T-054 (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
