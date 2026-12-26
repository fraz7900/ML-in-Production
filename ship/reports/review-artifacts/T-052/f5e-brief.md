# F5e: the waiting "thanks" lives in one place (T-048), app only

**Starts only after the user's yes to question 61 (D-566).** Part of: the app for the first small test (`docs/project-map.md`). Branch `agent/T-052-f5e-one-place` from `74e78f3630b5d51e07f7ac389dec5e8a158bbb83` (your F5d). Finding: F-T-048-780 in `data/reviews/t048-f5d-astra.json`; reproduction `f5d-s/remount.ts` with `receipt.test.ts` beside this file (main checkout, read only).

**The fault.** A report is accepted while another report form is open. `SignedInApp` takes the thanks (`claimThanks`) and lets it wait in its own state (`reportNotice`, `nextReportNotice`, `lastSaidReportId`, `thanksShown`) until the form is closed. If the screen is built anew in the same sign-in meanwhile (a suspension that is lifted, or `AppRoot` mounted again with the same store), that state is gone and nobody says the thanks. Since F5d no failing "Try again" covers it up by chance.

**The repair.** What waits belongs to the sign-in, not to the screen. `SafetyOutbox` holds the one waiting receipt: its number and whether it has been said (no words of the report, no person). The screen only draws it.

| Rule | After |
|---|---|
| Taking | Who takes a receipt's thanks stays as today: an open panel that says it itself first, else the app. When the app takes it, the outbox keeps it |
| Waiting | Not drawn while a report form is open, as today |
| Said | Drawn and announced once. After that it is marked as said in the outbox: a screen built anew does not say it or draw it again |
| Leaving | Goes away as today: other tab, other chat, a form opened after it was said |
| Newer receipt | As today: the newer takes the place and is said once |
| End of the sign-in | `close()` clears it; another person who signs in never sees it |

The words stay where they are (`REPORT_THANKS_TEXT` in the screen). The four pieces of state in `SignedInApp` that this replaces go away; nothing is kept in two places. About 20 to 40 changed product lines, only in `safetyOutbox.ts` and `SignedInApp.tsx` (`LateReportThanks` only if its props must change). If more seems needed, stop and ask.

**Not in this pass:** 761, 743, 752, 753 second half, F-T-054-200, 220, 221.

**Order.**
1. Read-back in five lines, then wait for my go.
2. First commit, red tests only (`__tests__/f5eApp.test.ts`): both ways of building anew (lifted suspension, `AppRoot` again), iOS counted at the announcement and Android at the live line, each (a) with a second attempt that fails by 500 and by timeout, and (b) with NO second attempt at all.
3. The repair. Then tests that were green before and must stay so: built anew AFTER it was said = not said again; two real acceptances = two thanks; signed out and another person in = nothing.
4. Your faults one by one, cache off, each proven loaded: the receipt back in the screen; not marked as said; not cleared at `close()`; drawn while a form is open; a second acceptance swallowed.

f5dApp, f5cApp, f5bApp, f5App and the near outbox suites stay green unchanged. Typecheck, lint. NOT the full run: I do that.
**Rules and trailer:** as in `f5d-brief.md`. The repository is public: no personal, cost, tester or legal details.
**Answer in few lines:** the head, the diff, red-then-green, the fault table, what was not run. Also in `data/f5e/pr-body.md`.
