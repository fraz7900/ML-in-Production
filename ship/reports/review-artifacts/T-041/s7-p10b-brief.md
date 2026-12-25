# T-041 S7 P10b: report and block from the card (still behind the switch)

The card of a practice request has a line "Report or block" that does nothing yet. Before the switch may go on, it must work.

**Read:** the plan `t041-s7-screens-design.md` sections 1.2, 2.2 rule 6, 3 ("Reused", "Meeting"), 6 row P10, 6.1 row P10 (block), 10 (points about a block); `PROJECT.md`, "yaarian" (report and block on profile, chat and call; what a block does; reports are kept); `ui/SafetyPanel`, `ui/ReportPanel`, `ui/SafetyNotices`, `viewmodel/block.ts`, `viewmodel/safetyOutbox.ts`; `pr-t041-s7-p6b1-body.md` (`subscribeBlocks`, `blocked`, `blockFailed`), `pr-t041-s7-p7b-body.md`, `pr-t041-s7-p10a-body.md`.

**Branch:** new `agent/T-041-s7-p10b-report-block` from `f1bfa0c6` (P11); **first commit:** the ordinary merge of `cf308ab5` (P10a; the stand-ins of the two doors need `microphone`), then the whole wiring of P10a in the layer if a line is missing.

1. "Report or block" on the card opens the panel that the profile uses today, with the context `profile` and the person who asks. It lies above the card; while it is open, neither "Yes" nor "Not now" can be hit, and the card under it is not replaced.
2. **Block:** the card goes at the tap, before the server answers; the request ends by the server; no text about it; if the block is clearly refused, today's box says so and the card may come back with the next list. Everything else as from a profile: the same request, the same notices.
3. **Report:** as from a profile; the card stays, unless the person blocks too.
4. The request may end while the panel is open: the panel stays, the report still goes out; afterwards no dead card.
5. A second card behind it: comes only when the panel is closed.
6. Tests: row P10 in 6.1 (block part), one deliberate fault for each promise; friends' panels unchanged.

About 200 lines, past 300 tell me, count before the last tests. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t041-s7-p10b-body.md`) and finish as before; the full app run once. Open cases: collect while reading, then stop once with options and your recommendation. The repository is public: no personal or device details in commits and texts.
