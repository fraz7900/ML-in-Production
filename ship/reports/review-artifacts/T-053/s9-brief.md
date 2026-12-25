# T-053 S9: a person can say in words what happened (the report form)

Somebody who reports a person can only pick a category today. The server and the contract already take a text; the app has no field for it, so whoever reads the reports would learn almost nothing, above all after a call.

**Read:** `ui/ReportPanel.tsx`, `ui/SafetyPanel.tsx`, `viewmodel/safetyOutbox.ts` (a report that waits for the network; what is kept, where, for how long), `ui/SafetyNotices`, their tests; the report's contract in `packages/shared` (the field for the text, its length, what is refused); `services/backend/src/safety/routes.ts` (what the server stores; read only); `PROJECT.md` "yaarian" (reports, privacy: nothing of it in a log).

**Your folder** stays. **Branch:** `agent/T-053-s9-report-words` from your `3db8cf39`, about 180 lines, past 260 tell me.

1. One field below the categories, everywhere the form stands (profile, chat, call, the card of a practice request): label "What happened? (optional)", several lines, the contract's greatest length, a quiet count only when little is left. Below it: "Please do not write names, addresses or phone numbers." The words that somebody typed are never lost by a ring, a failed sending, or turning the phone; they are gone after the report was sent, after "Close", and at sign-out.
2. The text goes out with the report, trimmed; empty means no field. A report that waits for the network keeps its text in memory as it keeps the rest; it is written to the phone's storage only if the rest of the report is today (say which).
3. A refusal because of the text (too long, a sign that the contract refuses) says so in simple words and keeps everything typed.
4. The keyboard never covers the "Send report" button; it scrolls at the largest type; screen reader: label, count spoken only at the limit.
5. Nothing else in the form changes: categories, thanks, the block beside it, the double-tap guard.
6. No text in any log, error or crash message (a marked word in a test).
7. Tests for each point with one deliberate fault; the present tests of the form unchanged, except for one that says there is no field.

No change in the server or `packages/shared`; if the contract does not fit, stop and tell me. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t053-s9-body.md`) and finish as before; the full app run once. The repository is public: no personal details.
