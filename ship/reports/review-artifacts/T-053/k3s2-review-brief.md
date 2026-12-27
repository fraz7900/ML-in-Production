# Round 2, delta review of K3s2, the staff menu (T-053, with point 445 of T-055), server only: fresh Astra = S, fresh Opus = O. SMALL

You wrote none of it. Read `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md` (round 2), Part D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the exact head.

- Branch `agent/T-053-k3s-menu-words`. Round 1 stood at `9d9016706dd0b33fe2c4f5d2b329000d98ed780f`; the pull request's base is `main` `964d5afd8f69f2d0c2f48efc17614e93af018846`. **The delta is `git diff 9d901670..<head>`: `src/staff/menu.ts` (28 lines) and `src/staff/k3s-menu.test.ts`.** Nothing else may have changed: check that.
- Round 1: Astra FAIL (850, 851 MAJOR; 852 MINOR), Opus PASS (855 to 859 MINOR). `k3s-s/` and `k3s-o/` beside this file, each with `REPLAY.md` and probes that can be run again.
- What the repair had to do: the table in `k3s2-brief.md`. Builder's scripts, fault list and logs: `k3s2-build/`: claims, not evidence.

## Decided by the orchestrator, not to be reported

- 859 was narrowed while building: when `m` stays on the same page, the last decision's answer stays on THAT page, also through Enter. Plain `b` does not carry it to the list or the menu, as before (693). The sentence in the brief about list and menu was mine and wrong.
- When the pair cannot be read but the second read shows another open report, `m` goes on to it.
- "714: refuses a linked code" in `k3k-repro.test.ts` is red now and then through its random handle; pull request #213 repairs that.
- 768 (c), 751, 764, 765, 766 and 720 to 724 are not in this slice.

## What to answer

1. Each id of round 1: fixed or not, by your own replay of the saved probes at the head (S: `k3s-s/verify.probe.test.ts`; O: `notice` and `people` in `k3s-o/`). Where a saved probe expected what is decided otherwise above, say so.
2. Did the repair break something? Look hardest at:
   - `keptNow`: is there a way in which "Your account is gone…" now stands twice (failedRead beside a receipt, the list of reports, the bans page), stays after an `ok`, or comes back after it?
   - `m`: every mix of the two reads (other, none, failed) with the report on the screen open, closed or deleted. Exactly one `open_report` line for each report really opened, none for a refusal. Never both the sentence and an offer of `m`.
   - `decision`: never shown on another report's page; never lost by a refused sibling, twice in a row either; right after a second decision on the same page.
   - `seen` with three reports: is each reachable in turn, also after refusals?
3. One planted fault of your own (O: two) in the changed lines, file cache off (`--no-fsModuleCache`), proven loaded, in memory or on a temporary copy.

This is the second round: a finding fails the gate only as BLOCKER or MAJOR, new or regression, with a saved reproduction. Everything else is MINOR. Measure each doubt against `9d901670` and against the base.

## Limits and result

First step after the "go": `git switch --detach` to the full head, then `git rev-parse HEAD`. Only your own worktree; scratch `data/k3s2-s/` (Astra) or `data/k3s2-o/` (Opus), made in a command of its own before the first log goes there. Own database `yaarian_k3s2s_test` (Astra) or `yaarian_k3s2o_test` (Opus) on 127.0.0.1, dropped at the end by its full name; the containers are running, start or stop none. Untracked files that you find are not yours: leave them. No `npx`, `sed -i`, heredoc, `rm`, `mv`, no variable in a redirect, no `git checkout` of files, installs, containers, commits, pushes or subagents; end only processes of your own. At most two workers. A dcg block: stop and report code and command (own scratch edits with the edit tool: D-583). For Codex: asking for escalated permission is the normal way out of your own sandbox (the database needs it); put scripts into your scratch and ask to run whole scripts, few and larger.

The orchestrator runs all of `src/staff`, the lock scan, typecheck, lint and the end-to-end scripts: do not repeat them.

Two files in your scratch, in the format of `docs/review-protocol.md`: `t053.json`, the round-1 ids with their new status, new ids `F-T-053-860` to `864` (Astra) or `865` to `869` (Opus); `t055.json` for point 445, new ids `F-T-055-472` to `474` (Astra) or `475` to `477` (Opus). Severity, class, cause tag, reproduction, `decision` null. A `REPLAY.md`. Then TWO verdicts at the head, for T-053 and for T-055 (PASS or FAIL), what you ran, and what you did not run. Leave the scratch until the orchestrator has copied it.
