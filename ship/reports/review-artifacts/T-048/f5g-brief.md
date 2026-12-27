# F5g: one accepted report is thanked once (T-048), app only

Part of: the app for the first small test (`docs/project-map.md`). Branch `agent/T-048-f5g-one-thanks` from `637021c2b494def8f41ff0538d9112523d5ab50e` (both reviews PASS there). Findings: F-T-048-795 and 796 in `data/reviews/t048-f5f-opus.json`; reproductions `f5f-o/e.test.ts`, `f5f-o/a.test.ts` (A3), helpers `f5f-o/saved/`, `f5f-o/hand.ts` beside this file (main checkout, read only; commands in `f5f-o/REPLAY.md`).
Files: `apps/mobile/src/ui/ReportPanel.tsx`, new `apps/mobile/__tests__/f5gApp.test.ts`. Nothing else.

**The fault (795).** A report without words runs out of time, is sent again from its own open form, the first request's 204 comes, then the second attempt fails. The app has already put that thanks in its waiting place. The failed second attempt then counts as delivered (`applied`) and `finish` says thanks a second time.

**The repair (corrected 2026-12-26 after the builder's read-back: a message report's form stays open after sending, `openOnly`, so a thanks left to the app would wait there unseen).** Two halves in `ReportPanel.tsx`:
1. *The form takes it.* In the `onSent` listener, second branch: a report WITHOUT words is also taken by this form when exactly this report (`keyOf`) is on its way from this form at that moment. So the thanks is said there and then, as with words. Under a cover it stays quiet, as now. A wordless report that this form is not sending stays with the app, as now.
2. *An inherited success adds nothing.* In `run`, when the attempt failed but `applied` is true, a REPORT does everything a success does, except saying the thanks: whoever took the earlier answer has said it or holds it.
An own 204 and every Block stay as they are, but see the count below.

**First commit, red where the fault is:** iOS counted at the announcement, Android at the live line; without words and with words; the second attempt fails with 500, and by running out of time: one thanks in all eight, said when the first answer comes, not only after Back. Both kinds of form: a message report (stays open) and one from a card or profile. Under a cover when the first answer comes: nothing beneath it, one thanks in all after it is gone and the form is left. Two real 204s from the same open form: one thanks, with and without words (with words it is so today; say in the report what the start commit does without). Also green before and after: the second attempt fails with nothing accepted: no thanks, the failure is said.
**796, one more test (green at once):** iOS, thanks said on a bare screen, a cover comes and goes: not said again.
**Second commit:** the repair, tests unchanged and green.
**Planted faults, one by one, cache off, proven loaded:** each half taken out alone; the form takes every wordless report, also one it is not sending; the inherited success does not close the form; an own 204 says nothing; `spokenOnlyFree` (`f5f-o/faults.js`, for 796).
Run the app's whole suite in two shards side by side, typecheck and lint. Older tests unchanged; if one becomes red, stop and tell me.

**Settled after the second read-back:** two real 204s are two accepted reports. If the first answer comes under a cover, two thanks are allowed (as since F-T-048-760); one test pins it down. Never two for one accepted report, never none.
**And:** half 1 holds only while the form itself is drawn, not while its Block confirmation stands in its place: then the app queues the thanks as today and says it once afterwards (one test, both systems). The same order with words, or with a failed line, is older: backlog, unchanged here. An order that the start commit also does wrong is noted, not repaired.

**Settled after the stop on test 701 (`t033-s3f-two-lines.test.ts`):** the repair stays; the test's hand-made receipt gets `unseen = true`, as `api.lateSuccess` gives it in the app; no assertion changes, its own commit, shown green on the start code and with the repair. Reason: a report receipt with `unseen = false` is always the sender's own answer or an inherited one, and only one report is on its way at a time (D-466). Reviewers: check this reason.
