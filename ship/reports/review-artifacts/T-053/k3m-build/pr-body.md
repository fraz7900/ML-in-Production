# K3m: one rule for what the staff screen may still say (T-053 and T-055, CRITICAL)

Branch: `agent/T-053-k3m-one-rule` (from `db08f5f1a3592a8e8bf1f9a997ad06f90aace91b`). Decision: D-568.

Rule: **A page about a person or a report is always drawn from a new reading. What is kept from before says only what HAPPENED, never how things are now or what will work next.**

## Changes
- `terminal.ts`: `print(lines, { replay })` defaults to `replay: false`. On `SIGCONT`: narrow check stays first for non-replayable pages (also cancels confirmed words via `questionWidth = 0`); any non-replayable page with lines (or cleared page at changed width) prints `"Press Enter to read the page again."` and cancels pending confirmed words; only replayable pages (code page and plain main menu without a kept sentence) redraw (and the code page redraws at both same and different width).
- `decisions.ts`: Added `DecisionOutcome` (`{ happened, found }`) and `*Outcome` helpers (`uncertainOutcomeParts`, `answeredParts`, `closeFromOutcome`, `preserveFromOutcome`, `emptyFromOutcome`, `decideOnReportOutcome`, `liftFromOutcome`); kept `decideOnReport`/`liftFrom`/`uncertainOutcome` returning `string[]` for existing direct callers (`k3h-missing.test.ts:151`). Renamed `DecisionProgress` member `already_closed_code_route` -> `already_closed`. Updated `stateLine()` lostPhone sentence to `"Look the handle up again in Somebody lost their phone."`. Kept `"Look again in a minute."` in `happened` for `uncertainOutcomeParts` so retry guidance survives failed reads.
- `main.ts`: Replaced `LINKED_AGAIN` / `closed_no_code` / `closed_code_unknown` / `already_closed` promises with `"Look the handle up again in Somebody lost their phone."`; plain `code_unseen` keeps `"Make a new one from Make an invitation code."`.
- `menu.ts`: One `DecisionOutcome` / `afterEnter` path across all 4 loops (`runMenu`, `reports`, `report`, `bars`) so `found` is shown once and empty Enter keeps only `happened`. `remember()` stores only `notice.happened` in `state.sticky`. `showCodeOnce` returns `EMPTY_NOTICE` when interrupted and prints with `{ replay: true }`. `runMenu` prints with `{ replay: !shown }`. `report()` decline branch after `m` re-reads the first report with `{ confirmed: true, logOpen: false }` and keeps `"Not read."`. `CLOSED_RETRY`, `closedMeanwhile`, and `issueLinkedCode` use `"Look the handle up again in Somebody lost their phone."`.
- Tests: Commit 1 (`872e930a`) red reproductions in `k3m-rule.test.ts` and `k3m-terminal.test.ts` (10/10 failed red). Commit 2 adds fix, 753 test, and orchestrator-approved older test edits (`k3k-resize.test.ts`, `k3l-terminal.test.ts`, `k3k-repro.test.ts:217`, `k3i-terminal.test.ts:10`).

## Survey of every kept sentence / kept page in `src/staff`
| Place | What is printed/kept | Why it keeps to the rule |
|---|---|---|
| `terminal.ts` `SIGCONT` | Replay only when `opts.replay === true` (code page, plain main menu without a kept sentence); otherwise `"Press Enter to read the page again."` (or `TOO_NARROW` below `MIN_WIDTH`), `questionWidth = 0`. | No person/report/confirmation page is ever redrawn from memory at any width. |
| `menu.ts` `showCodeOnce` | One-time code page with `{ replay: true }`. | Holds no mutable person/report state; cleared on Enter and never shown again. |
| `menu.ts` `runMenu` | Main menu with `{ replay: !shown }`; `[state.sticky, ...joinNotice(notice)]`; `afterEnter(notice)` on empty Enter. | Plain menu has no mutable state; kept notice drops `found` on Enter. |
| `menu.ts` `reports` | `[state.sticky, ...joinNotice(notice)]` above fresh `listScreen`; `afterEnter(notice)` on empty Enter. | List is freshly read; kept notice drops `found` on Enter. |
| `menu.ts` `report` | `joinNotice(notice)` below fresh `reportScreen`; `afterEnter(notice)` on empty Enter and re-read without second `open_report`; decline after `m` re-reads without second `open_report` and keeps `"Not read."`. | Report is freshly read on Enter and decline; `found` dropped on Enter. |
| `menu.ts` `bars` | `[state.sticky, ...joinNotice(notice)]` below fresh `inForceScreen`; `afterEnter(notice)` on empty Enter. | List is freshly read; kept notice drops `found` on Enter. |
| `menu.ts` `remember` | Stores `notice.happened.join(" ")` in `state.sticky`. | Never stores `found` state sentences. |
| `menu.ts` `CLOSED_RETRY`, `closedMeanwhile`, `issueLinkedCode` | `"Look the handle up again in Somebody lost their phone."` | States where to look; makes no promise of what will work. |
| `main.ts` `FINAL_DECISION` | `already_closed`, `closed_no_code`, `closed_code_unknown`, `linked_code_unseen`, `closed_code_unseen` use `"Look the handle up again in Somebody lost their phone."`; `code_unseen` keeps `"Make a new one from Make an invitation code."`. | Says only what happened and where to look (plain code needs no person). |
| `decisions.ts` `uncertainOutcomeParts` | `happened`: uncertain heading + `"Look again in a minute."`; `found`: `stateLine(...)`. | Retry guidance stays; current-state line is shown once and dropped on Enter. |

## Single-fault proofs (`fsModuleCache: false`, one by one, all proven loaded by `data/k3m/marks.txt`)
| Fault | Result | Loaded | Test |
|---|---|---|---|
| `enter-keeps-found` | RED | true | `393: empty Enter drops the found bio state` |
| `enter-drops-happened` | RED | true | `393: empty Enter drops the found bio state` |
| `bars-keeps-found` | RED | true | `393: empty Enter in bars list drops` |
| `decline-no-reread` | RED | true | `754/394: declining another report re-reads` |
| `decline-second-open-log` | RED | true | `754/394: declining another report re-reads` |
| `fg-replays-non-replayable` | RED | true | `752/392: same-width fg on an open report` |
| `fg-accepts-confirmed-word` | RED | true | `752/392: same-width fg at empty confirmation` |
| `code-lost-after-fg` | RED | true | `752: code page replays after fg` |
| `closed-meanwhile-promises-code` | RED | true | `750: closedMeanwhile never promises type code` |
| `final-line-promises-code` | RED | true | `750/751: Ctrl-C final line never promises type code` |
| `753-early-code-page` | RED | true | `753: the actual invitation code appears exactly once` |
| `753-raw-repeat-after-enter` | RED | true | `753: the actual invitation code appears exactly once` |

## Follow-up: `DecisionOutcome { shown, kept }` sentence sorting
- Replaced `{ happened, found }` with `{ shown, kept }` across `decisions.ts` and `menu.ts` so `shown` is always byte-for-byte identical to the original wording/order, and `kept` holds only state-free past facts (`Nothing was done.`, `No code was made.`, `It cannot be read here.`, `Done.`, etc.; `[]` for pure state refusals like suspended/banned/newer-account/not-found report).
- Added `ANSWER_KEPT`, `CLOSING_KEPT`, `INVITE_KEPT`, `inviteOutcome`, `ACCOUNT_GONE_OUTCOME`, `wordOutcome`, `sameText`/`happenedOnly`, `shownOnly`, and `shownKept`.
- `remember()` stores only `notice.kept` in `state.sticky` and filters kept lines out of `shown` so `runMenu`, `reports`, `report`, and `bars` never duplicate `"Done."` and `"Done."` stays after Enter in `"in force now"`.
- Commit `6e7c724a`: 13/13 red tests in `k3m-sorting.test.ts`; after repair, all 23 `k3*.test.ts` files (**236/236 passed**), `typecheck`, and `lint` passed with no older tests changed.
- Single-fault proofs (`data/k3m/faults-sorting.mjs`, `fsModuleCache: false`, all proven loaded in `data/k3m/marks.txt`):
  - `kept-equals-shown`: **RED (loaded=true)**
  - `sticky-takes-shown`: **RED (loaded=true)**
  - `bars-done-lost-on-enter`: **RED (loaded=true)**

## Follow-up: deduplicate `state.sticky` vs `notice.kept` (`keptNow`)
- Added `keptNow(state, notice) = state.sticky ? [] : notice.kept` in `menu.ts`, used by `afterEnter`, `reports()`, `bars()`, and `report()` so kept sentences are never printed twice while `state.sticky` holds them, and never lost across Enters.
- In `report()` when `answer.answer !== "shown"`, used `wordOutcome` split with `keptNow` instead of `happenedOnly`.
- Commit `330abfb7`: added 5 duplicate-count tests to `k3m-sorting.test.ts` (3 failed red with count 2; `report decision then failed list read` and 2-Enter report/bars passed).
- Fault proofs (`data/k3m/faults-dedupe.mjs`, `fsModuleCache: false`, proven loaded in `data/k3m/marks.txt`):
  - `kept-now-always-kept`: **RED (loaded=true)**
  - `kept-now-always-empty`: **RED (loaded=true)**

## Checks
- `k3*.test.ts` (23 files): **241/241 passed**.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- Not run: full staff suite (orchestrator runs it), CI, full monorepo tests.
