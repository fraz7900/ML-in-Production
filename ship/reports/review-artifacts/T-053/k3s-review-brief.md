# Review of K3s, the staff menu says what is true now (T-053, with one point of T-055), server only: fresh Astra = S, fresh Opus = O. A SMALL review

You wrote none of it. Read first `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

- Branch `agent/T-053-k3s-menu-words`, base `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. Files under `projects/yaarian/services/backend/src/staff/`: `menu.ts`, `decisions.ts` (one sentence), `read.ts` (one added boolean), new `k3s-menu.test.ts`, and small changes in three older tests.
- Task: `k3s-brief.md` beside this file: its table says what must be true afterwards. Builder's text, fault script and logs: `k3s-build/`. They are claims, not evidence.
- Earlier evidence with probes that can be run again: `k3m-o/`, `k3m-s/`, `k3p-o/`, `k3p-s/`, each with a `REPLAY.md`. What the command does as a whole: `k3n-review-brief.md` and the older briefs it names, only as far as you need it.

## Decided by the orchestrator, not to be reported

- 763 is a refusal at the look-up, like the neighbouring answers. The refusal after the word stays too.
- Older tests changed with approval: the expectation of 763 in `k3k-repro.test.ts` ("696: a successor that is already closed …"), and the sentence of 821 in `decisions.test.ts` and `k3m-sorting.test.ts`. Nothing else may have changed there: check that.
- 768 (c), 751, 764, 765, 766 and 720 to 724 are not in this slice.

## Look hardest at

1. **A decision is never lost and never said twice.** 820 now leaves the notice in the session after a handle that nobody has. Go through every way out from there: another unknown handle, an empty handle, `3`, `1`, `2`, `q`, a cleared screen, a narrow window, a failed read.
2. **763 must not lock a person out.** The newest closed handle still leads to a code; a handle of a person who closed the account, one closed by staff, one whose newer account is being erased, two accounts closed at almost the same time (`lock_seq` decides). Is the answer the same rule that the refusal after the word uses (`codes.ts`)? If the two rules differ, somebody gets a refusal with no way on.
3. **783:** the line goes only when the account is known to be there again. A failed or slow read keeps it. Does Enter on the menu now take noticeably longer, or write a log line that nobody asked for?
4. **762:** the pair changes while `m` is pressed; the read of the pair fails; the report on the screen was closed meanwhile. Is `open_report` written exactly when a report is really opened?
5. **767:** several kept sentences beside a failed read: each once, none lost, in the same order as before.
6. No sentence tells staff something about a person that they could not see before, except the one of 763.

Two planted faults of your own (O: three), file cache off (`--no-fsModuleCache`), each proven loaded, on temporary copies or in memory; no tracked file stays changed. Measure each doubt against the base: what was already so there is pre-existing.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then check `git rev-parse HEAD`. Only your own worktree; scratch `data/k3s-s/` (Astra) or `data/k3s-o/` (Opus), made in a command of its own before the first log goes there. Own database `yaarian_k3ss_test` (Astra) or `yaarian_k3so2_test` (Opus) on 127.0.0.1, dropped at the end by its full name; the containers are running, start or stop none. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. At most two workers: the machine is short of memory. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox (the database needs it); put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs all of `src/staff`, the lock scan, typecheck, lint and the end-to-end scripts: do not repeat them.

Two files in your scratch, in the format of `docs/review-protocol.md`: `t053.json`, ids `F-T-053-850` to `854` (Astra) or `855` to `859` (Opus); `t055.json` for the one point 445 (the warning at a bio), ids `F-T-055-466` to `468` (Astra) or `469` to `471` (Opus). Severity, class, cause tag, reproduction, `decision` null. Then TWO verdicts at the head, for T-053 and for T-055 (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
