## T-041 S7 P7b and P9b: the practice layer, the waiting screen, and the card's place

On top of P7a, with the merge of `8194c503`. `PRACTICE_SCREENS_ENABLED` stays `false`: nothing of this is drawn, so nothing changes for users. No other switch is touched.

**What it does**
- `ui/PracticeLayer.tsx`, in both returns of `SignedInApp`, between `Underneath` and the call's screen. From top to bottom: call screen, "Connecting", card, waiting or ending, the app.
- `ui/PracticeWait.tsx` with `viewmodel/practiceWait.ts`: sending, waiting, no network, "not sent" (Try again, Close), the ending, the refusals, "You already have an open request." (Cancel it, Close), and "Connecting…" after the yes. No countdown, no bar. All words come from `practiceTexts.ts`.
- **P9b:** the card (`PracticeCard`) stands in the layer and speaks through `useSpoken`.
- A full practice screen is no overlay: `Underneath` is not drawn (kept mounted), out of a screen reader's reach, and an open keyboard closes. The box for failed blocks stays below the screen.
- Android's back button is "Cancel" or "Close" of the screen on top, never "Cancel it". Under a call's screen the practice screens neither speak nor take the button.
- "Connecting…" of a practice call is said by the practice screen; the call's screen does not say it again.

**Tests and faults:** `t041-s7-p7b.test.ts`; 21 deliberate faults, each turns a test red.

**Results:** app tests 198 suites passed (2890, 10 todo); typecheck, lint and `scripts/check.sh` pass.

**Not there yet, needed before the switch**
- "Report or block" on the card does nothing until P10 gives it its panel.
- Nothing tried on a phone. In particular: that the app is at the same place in its lists after a practice screen goes (the tests show only that it stays mounted); how the card, the box and the largest type lie together; and what TalkBack says when a screen first appears (a live region reads changes).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
