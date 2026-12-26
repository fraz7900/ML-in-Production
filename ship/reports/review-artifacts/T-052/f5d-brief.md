# F5d: a failed "Try again" is no second receipt (T-048), one line and its tests, app only

**Starts only after the user's yes to question 60 (D-564).** Branch `agent/T-052-f5d-one-receipt` from `881de50994e081d73cc659ce3747d61458092f6f` (your F5c). Findings: `data/reviews/t0{48,52}-f5c-astra.json`; reproductions `f5c-s/` beside this file (`orders.test.ts`, `live.test.ts`, `profile.test.ts`), main checkout, read only.

| Point | Repair |
|---|---|
| 760 (MAJOR) | A report is out for more than 30 seconds, the person taps "Try again", the first attempt is accepted (thanks, once), then the second one fails or times out. `SafetyOutbox.sendAgain` then calls `sent(request, true)` because the first has arrived, and the app takes it for a new receipt with a new id: thanked twice. After: a report that was only accepted EARLIER still tidies up as today, but is not told to the app as a new receipt. Two real acceptances stay two thanks. A Block keeps `unseen = true` in every case: `block.applied` and the friends list depend on it |
| 762 (MINOR) | Test only: a covered profile form that would always close, or loses what was sent, goes red |
| 700, rest (MINOR) | Test only: the saved fault `m11_onlyUnseen` in its real direction (`!unseen`) goes red: after a late success, "Back" and opening again, the advice stays away |

**Not in this pass** (backlog): 761 (older: another draft cannot be sent after a late receipt), 752, 753 second half, 743, F-T-054-200, 220, 221. No other product line. If more seems needed, stop and ask.

**Order:** red tests first (`__tests__/f5dApp.test.ts`: iOS counted at the announcement, Android at the live line, the second attempt failing by 500 and by timeout, with and without words); then the line; then the two tests; then your faults one by one, cache off, proven loaded: the old line back; `unseen` false also for a Block; two real acceptances counted as one; and one for each new test. f5cApp, f5bApp, f5App and the near outbox suites stay green unchanged. Typecheck, lint. NOT the full run: I do that.
**Rules and trailer:** as in `f5c-brief.md`. **Answer in few lines:** the head, the diff, red-then-green, the fault table, what was not run. Also in `data/f5d/pr-body.md`.
