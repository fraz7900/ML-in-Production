# T-041 S4d, last small correction (the user's decision D-385 (a)): the 30-second rule

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and your plan in at most eight lines; then STOP until the orchestrator replies.

**The rule (the user's, D-302):** when only one person is left in a running call, the call ends after 30 seconds; the 30 seconds begin anew only with the FIRST arrival of a person, never with a return. Calls and this loop are switched off today.

- Two branches, one after the other: the loop `agent/T-041-s4d-occupancy` (head `79f53639`) and, on top of it, its wiring `agent/T-041-s4d-config` (head `34f9a1d9`). Your folder is named in your prompt; packages installed, shared code built. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): the findings F-T-041-1081 in `data/reviews/s4d-astra-r2.json`, 862, 1082 (and 1061 if it is open there) in `data/reviews/s4d-config-astra-r2.json`; the reviewers' tests in `ship/reports/review-artifacts/T-041/` (`s4d-astra-r2/`, `s4d-config-astra-r2/`, `s4d-opus-r3/` or similar names); D-302, D-375, D-385 in `ship/decisions.md`; `docs/join-check.md` in the backend folder. How the newer loop solved the same stop problem: `git show c7c03b5d:projects/yaarian/services/backend/src/app.ts` (search for `closeRequested` and `mustEnd`) and its test `calls-must-end-app.test.ts` in the same commit.

## Do (tests first), nothing else
1. **1081, on the loop branch:** somebody who visits a call for a moment before the server's first look and comes back later must count as a return. Today an allowed join before the first look is not remembered, so the return begins the 30 seconds anew and the empty call ends after about 60. Remember who has arrived before the first look, and carry it into the first watch; forget it when the call is no longer live (nothing may grow without end).
2. Merge the loop branch into the config branch.
3. **862, on the config branch:** the stop of the loop is the first thing a close does: its own `preClose` hook is registered before `registerEvents`, whose own hook can wait for a silent database.
4. **1082, on the config branch:** if the close begins while the server is still starting (an `onReady` hook waits, for example for Redis), the loop is never started, or is stopped at once, whatever the order.
5. The README sentence of 1061 if it is still open.

## Tests
Each of 1, 3 and 4: the reviewer's own case turns red without the correction and green with it. For 1 also: a visit before the first look by the person who stays; two visitors; the visitor returns twice; a first arrival after the first look still begins the 30 seconds anew. The reviewers' random orders (thousands of schedules against a simple model), adapted in your scratch: no call ends too early, none later than about 33 seconds after it may. Virtual clocks as in the existing tests, no sleeps.

## Limits
- About 120 lines with tests on both branches together; past 170 tell me first. No existing test gets weaker. CRITICAL area (`rooms/**`).
- Not here: the other loop, the app, `packages/shared/**`, the switch of the loop.
- Search `projects/yaarian/scripts` for anything that changes (D-405). Checks: single files (2 workers), typecheck, lint, `bash scripts/check.sh`; the full backend suite and `npm run test:e2e` once each on the config branch, **after asking me**. WIP commits stay local; push each branch once, when all is green; no pull request. Texts: `data/pr-s4d-body.md` (one text for both parts; the present one is `ship/reports/review-artifacts/T-041/pr-s4d-body.md`), without results of reviews.
- Commands (D-331): write tool for files, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`; a blocked command is reported, nobody uses `dcg allow-once`. No install, no `shipctl`, no memory files. Nobody pushes to `main`, force-pushes or deletes a branch.

Finish with a short message: both heads, lines, what each test proves, results, open points.
