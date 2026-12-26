# K3l: fresh report redraw, render width, 695 Ctrl-C route, 740 text, 742/391 tests

Branch: `agent/T-053-k3l-fresh-screen` (from `90322c2338daca496fe63e0ccc4a209561814c7a`). Decision: D-565.

## Changes
- `menu.ts`:
  - `report()`: on empty Enter (`!typed`, including after a changed-width resume), re-read the report with `readReport(pool, reader, id, { confirmed: true, logOpen: false })` before redrawing (743, T-055 390). A failed read returns immediately without showing old data; `notice` stays through one Enter.
  - `INVITE_ERRORS.changed`: `"This person has had another account since. No code was made. Look the handle up again."` (740).
  - `closedMeanwhile(session, person)`: when `person.status === "closed" && person.newerStatus === null`, call `session.onDecision?.("already_closed_code_route")` (rest of 695).
- `terminal.ts`:
  - Track `lastLinesWidth` alongside `lastLines` (set in `print`, cleared in `clear` and width-changed `SIGCONT`).
  - On `SIGCONT`, print `"Press Enter to go back because the window width changed."` and clear pending state when `(waiting && currentWidth !== questionWidth) || (lastLines.length > 0 && currentWidth !== lastLinesWidth)` (741).
- `decisions.ts`:
  - Added `"already_closed_code_route"` to `DecisionProgress` type union only (orchestrator-approved exception).
- `main.ts`:
  - Added `FINAL_DECISION.already_closed_code_route` sentence (rest of 695).
- Tests:
  - Commit 1 (`e17c3cc9`): red reproductions in `src/staff/k3l-fresh.test.ts` and `src/staff/k3l-terminal.test.ts` (7 failed / 2 passed before fix).
  - Commit 2: repairs plus 742 and T-055 391 tests in `src/staff/k3l-fresh.test.ts` (14/14 passed).

## Older test note (NOT changed)
- `services/backend/src/staff/k3k-repro.test.ts:172` asserts the old `INVITE_ERRORS.changed` text (`"This person has had another account since. Nothing was done. Look the handle up again."`). It fails now because of row 740 (`"No code was made."`). Per the brief, no older test was modified.

## Single-fault proofs (`fsModuleCache: false`, one by one, each proven loaded by `data/k3l/marks.txt`)

| Fault | Result | Loaded | Test |
|---|---|---|---|
| `no-reread-on-enter` | RED | true | `743: empty Enter on an open report reads again` |
| `failed-read-draws-old-view` | RED | true | `743/390: a failed re-read on empty Enter` |
| `second-open-report-log` | RED | true | `743: empty Enter on an open report reads again` |
| `notice-lost-on-enter` | RED | true | `743: the notice below the report stays through one empty Enter` |
| `changed-says-nothing-was-done` | RED | true | `740: changed-account refusal` |
| `width-not-kept` | RED | true | `741/390: resume report after reflow` |
| `width-only-for-confirmed-words` | RED | true | `741/390: resume report after reflow` |
| `new-last-line-missing` | RED | true | `695: Ctrl-C after colleague closed account keeps the code route` |
| `new-last-line-when-newer-exists` | RED | true | `695: Ctrl-C after colleague closed account omits code route` |
| `code-printed-after-enter` | RED | true | `742: prints the code exactly once` |
| `wrong-invite-days-30` | RED | true | `742: shows and stores 14 days` |
| `plain-code-not-sticky` | RED | true | `742: keeps the plain code sentence across a failed reading` |
| `391-no-now-deleted` | RED | true | `391: lost reply on emptying bio states the present state for a deleted account` |
| `391-deny-live` | RED | true | `391: lost reply on emptying bio states the present state for a living account` |

## Checks
- `k3l-fresh.test.ts` + `k3l-terminal.test.ts`: 14/14 passed.
- `k3k-*.test.ts`, `k3h-*.test.ts`, `k3i-*.test.ts`, `k3j-*.test.ts`: 113/114 passed (1 failed: `k3k-repro.test.ts:172` old 740 text).
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- Not run: full staff suite (orchestrator runs it), CI, full monorepo tests.
