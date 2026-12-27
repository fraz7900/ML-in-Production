# F5g: one accepted report is thanked once (T-048), app only

Part of: the app for the first small test (`docs/project-map.md`). Branch `agent/T-048-f5g-one-thanks` from `637021c2b494def8f41ff0538d9112523d5ab50e` (both reviews PASS there). Findings: F-T-048-795 and 796 in `data/reviews/t048-f5f-opus.json`; reproductions `f5f-o/e.test.ts`, `f5f-o/a.test.ts` (A3), helpers `f5f-o/saved/`, `f5f-o/hand.ts` beside this file (main checkout, read only; commands in `f5f-o/REPLAY.md`).
Files: `apps/mobile/src/ui/ReportPanel.tsx`, new `apps/mobile/__tests__/f5gApp.test.ts`. Nothing else.

**The fault (795).** A report without words runs out of time, is sent again from its own open form, the first request's 204 comes, then the second attempt fails. The app has already put that thanks in its waiting place. The failed second attempt then counts as delivered (`applied`) and `finish` says thanks a second time.

**The repair.** In `run`, a success that is only inherited (the attempt failed, `applied` is true) does everything a success does, except that a REPORT's form does not say its own thanks: whoever took the earlier answer says it. The form closes and remembers what was sent, as now. An own 204 stays exactly as it is. A block stays exactly as it is.
Check before you build, by reading `safetyOutbox.ts` (`sent`, `onSent`, `claimThanks`) and the listener in `SignedInApp.tsx`: in which case could nobody say the thanks after this change? If you find one, stop and tell me.

**First commit, red where the fault is:** iOS counted at the announcement, Android at the live line; without words and with words; the second attempt fails with 500, and by running out of time: one thanks in all eight. Also green before and after: two own 204s behave as at the start commit (count what the start commit does and write that number down); the second attempt fails with nothing accepted: no thanks, the failure is said.
**796, one more test (green at once):** iOS, thanks said on a bare screen, a cover comes and goes: not said again.
**Second commit:** the repair, tests unchanged and green.
**Planted faults, one by one, cache off, proven loaded:** the repair taken out; the inherited success does not close the form; an own 204 says nothing; `spokenOnlyFree` (`f5f-o/faults.js`, for 796).
Run the app's whole suite in two shards side by side, typecheck and lint. Older tests unchanged; if one becomes red, stop and tell me.
