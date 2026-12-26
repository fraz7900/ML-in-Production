# T-048 A7j: "Report message" does what it says

App only. **Branch:** `agent/T-048-a7j-report-message` from the head of A7i (with A7h2 merged). Rules for commands, tests and the end as in `a7i-brief.md` beside this file.

**Today:** a tap on "Report message" under a message in a chat only notes which message the "Report" further down is about. Nothing changes that a person can see, so they must think that it did nothing, or that it was reported. And a later "Report" about the person still carries that message without saying so (`src/screens/ChatScreen.tsx`, `src/ui/ReportPanel.tsx`).

**Wanted**
1. A tap on "Report message" opens the report form for exactly that message: the screen shows "Report", the words of that message ("About this message:" and the message), and the form with its reasons, the field and "Send"; the other messages are not drawn meanwhile. The focus of a screen reader goes to the title. Back leads to the chat, to the same place, and the message is not chosen any more.
2. "Report" at the end of the chat is about the person, without a message, always. Nobody ever sends a message id that the form did not show.
3. Words already typed in the one form are not lost and not carried over to another message without being seen: decide as the box for drafts (`outbox.draft`) does it today for one person, and write down what a person sees.
4. After sending: today's sentence, and the way back to the chat. A failed report keeps its words, as today. If the person is gone meanwhile, the rules of A7b1 and A7d hold (the form stays, "This chat is no longer available. You can still send your report."); the quoted message stays with it.
5. All guards stay: double taps, nothing spoken beneath a cover, a call that comes over the form.

The walk with the real React no longer lists "Report message" as a button that may do nothing. Tests first, red. Faults of your own, each red: the id of another message, the id after going back, the words lost.
At most 200 lines with tests; past 280 stop. Text `data/pr-t048-a7j-body.md`. Unclear points: write them with your recommendation, then wait for my go.
